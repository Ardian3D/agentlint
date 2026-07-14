/**
 * Bounded retention dry-run / apply (Phase 8).
 * Never deletes active audits, non-terminal payments, or financial ledger casually.
 * Prefer soft boundaries; hard delete only disposable terminal data past retention.
 */

import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { audits, usageEvents, operatorEvents, type DatabaseClient } from "@agentlint/database";
import type { Logger } from "../../logger.js";
import type { OperationsService } from "./operations-service.js";

export type RetentionPolicy = {
  /** Terminal audit rows older than this many days may be candidates. Default 90. */
  auditTerminalDays: number;
  /** Usage events older than this many days. Default 90. */
  usageEventDays: number;
  /** Operator events older than this many days. Default 180. */
  operatorEventDays: number;
  /** Max rows deleted per table per apply. Default 100. */
  batchLimit: number;
};

export type RetentionPlan = {
  dryRun: boolean;
  generatedAt: string;
  policy: RetentionPolicy;
  candidates: {
    terminalAudits: number;
    usageEvents: number;
    operatorEvents: number;
  };
  deleted?: {
    terminalAudits: number;
    usageEvents: number;
    operatorEvents: number;
  };
  notes: string[];
};

const DEFAULT_POLICY: RetentionPolicy = {
  auditTerminalDays: 90,
  usageEventDays: 90,
  operatorEventDays: 180,
  batchLimit: 100,
};

const TERMINAL_STATUSES = ["completed", "failed", "rejected", "timed_out"] as const;

export class RetentionService {
  constructor(
    private readonly deps: {
      db: DatabaseClient;
      logger: Logger;
      operations: OperationsService;
      policy?: Partial<RetentionPolicy>;
    },
  ) {}

  private policy(): RetentionPolicy {
    return { ...DEFAULT_POLICY, ...this.deps.policy };
  }

  private cutoffs(p: RetentionPolicy) {
    const dayMs = 86_400_000;
    return {
      audit: new Date(Date.now() - p.auditTerminalDays * dayMs),
      usage: new Date(Date.now() - p.usageEventDays * dayMs),
      operator: new Date(Date.now() - p.operatorEventDays * dayMs),
    };
  }

  async dryRun(): Promise<RetentionPlan> {
    return this.run(true);
  }

  async apply(input: { operatorLabel: string; requestId?: string }): Promise<RetentionPlan> {
    const plan = await this.run(false);
    await this.deps.operations.appendOperatorEvent({
      eventType: "retention_applied",
      operatorLabel: input.operatorLabel,
      requestId: input.requestId,
      objectType: "retention",
      afterState: {
        deleted: plan.deleted,
        policy: plan.policy,
      },
      result: "ok",
    });
    return plan;
  }

  private async run(dryRun: boolean): Promise<RetentionPlan> {
    const p = this.policy();
    const cut = this.cutoffs(p);
    const db = this.deps.db.db;
    const limit = Math.min(Math.max(p.batchLimit, 1), 500);

    const terminalAuditCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(audits)
      .where(
        and(
          inArray(audits.status, [...TERMINAL_STATUSES]),
          lt(audits.createdAt, cut.audit),
          // Never touch rows still linked as non-settled payment recovery targets
          sql`NOT EXISTS (
            SELECT 1 FROM payment_intents pi
            WHERE pi.audit_id = ${audits.id}
              AND pi.status IN ('required','verification_pending','verified','settlement_pending','manual_review')
          )`,
        ),
      );

    const usageCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(usageEvents)
      .where(lt(usageEvents.createdAt, cut.usage));

    const opCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(operatorEvents)
      .where(lt(operatorEvents.createdAt, cut.operator));

    const candidates = {
      terminalAudits: Number(terminalAuditCount[0]?.count) || 0,
      usageEvents: Number(usageCount[0]?.count) || 0,
      operatorEvents: Number(opCount[0]?.count) || 0,
    };

    const notes = [
      "Active/non-terminal audits are never deleted.",
      "Payment intents and payment_events are never hard-deleted by retention.",
      "Reports cascade only when a terminal audit is deleted after payment linkage checks.",
      "batchLimit caps rows per apply for safe bounded runs.",
    ];

    if (dryRun) {
      await this.deps.operations.appendOperatorEvent({
        eventType: "retention_dry_run",
        operatorLabel: "system",
        objectType: "retention",
        afterState: { candidates, policy: p },
        result: "dry_run",
      });
      return {
        dryRun: true,
        generatedAt: new Date().toISOString(),
        policy: p,
        candidates,
        notes,
      };
    }

    // Apply bounded deletes: usage + operator events first (low risk), then terminal audits
    // that are not referenced by non-terminal payments.
    let deletedUsage = 0;
    let deletedOps = 0;
    let deletedAudits = 0;

    const usageIds = await db
      .select({ id: usageEvents.id })
      .from(usageEvents)
      .where(lt(usageEvents.createdAt, cut.usage))
      .limit(limit);
    if (usageIds.length > 0) {
      const ids = usageIds.map((r) => r.id);
      await db.delete(usageEvents).where(inArray(usageEvents.id, ids));
      deletedUsage = ids.length;
    }

    const opIds = await db
      .select({ id: operatorEvents.id })
      .from(operatorEvents)
      .where(lt(operatorEvents.createdAt, cut.operator))
      .limit(limit);
    if (opIds.length > 0) {
      const ids = opIds.map((r) => r.id);
      await db.delete(operatorEvents).where(inArray(operatorEvents.id, ids));
      deletedOps = ids.length;
    }

    // Terminal audits: only if no payment_intents reference (RESTRICT on audit_id)
    // and no payment_events RESTRICT — skip audits with any payment_intent or payment_event.
    const auditCandidates = await db
      .select({ id: audits.id })
      .from(audits)
      .where(
        and(
          inArray(audits.status, [...TERMINAL_STATUSES]),
          lt(audits.createdAt, cut.audit),
          sql`NOT EXISTS (SELECT 1 FROM payment_intents pi WHERE pi.audit_id = ${audits.id})`,
          sql`NOT EXISTS (SELECT 1 FROM payment_events pe WHERE pe.audit_id = ${audits.id})`,
        ),
      )
      .limit(limit);

    for (const row of auditCandidates) {
      try {
        // Cascade findings/runs/reports/ai via FK; payment rows blocked by NOT EXISTS.
        await db.delete(audits).where(eq(audits.id, row.id));
        deletedAudits += 1;
      } catch {
        // skip row on FK race
      }
    }

    this.deps.logger.info(
      {
        event: "retention_applied",
        deletedUsage,
        deletedOps,
        deletedAudits,
      },
      "Retention apply completed",
    );

    return {
      dryRun: false,
      generatedAt: new Date().toISOString(),
      policy: p,
      candidates,
      deleted: {
        terminalAudits: deletedAudits,
        usageEvents: deletedUsage,
        operatorEvents: deletedOps,
      },
      notes,
    };
  }
}
