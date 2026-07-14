/**
 * Bounded retention dry-run / apply (Phase 8 closure).
 * Apply requires explicit confirmation; advisory lock; oldest-first; deadline.
 */

import { and, eq, inArray, lt, sql, asc } from "drizzle-orm";
import { audits, usageEvents, operatorEvents, type DatabaseClient } from "@agentlint/database";
import type { Logger } from "../../logger.js";
import type { OperationsService } from "./operations-service.js";

export type RetentionPolicy = {
  auditTerminalDays: number;
  usageEventDays: number;
  operatorEventDays: number;
  batchLimit: number;
  /** Hard max rows deleted per table per apply (cap). */
  hardCap: number;
  /** Max runtime ms for apply. */
  maxRuntimeMs: number;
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
  rejected?: string;
};

export const RETENTION_CONFIRM_TOKEN = "APPLY_RETENTION";

const DEFAULT_POLICY: RetentionPolicy = {
  auditTerminalDays: 90,
  usageEventDays: 90,
  operatorEventDays: 180,
  batchLimit: 100,
  hardCap: 500,
  maxRuntimeMs: 30_000,
};

const TERMINAL_STATUSES = ["completed", "failed", "rejected", "timed_out"] as const;

/** Postgres advisory lock key for retention apply (namespace). */
const RETENTION_LOCK_KEY1 = 0x41_4c_52_54; // 'ALRT'
const RETENTION_LOCK_KEY2 = 0x0000_0008;

export class RetentionService {
  private lastFailed = false;

  constructor(
    private readonly deps: {
      db: DatabaseClient;
      logger: Logger;
      operations: OperationsService;
      policy?: Partial<RetentionPolicy>;
    },
  ) {}

  lastRetentionFailed(): boolean {
    return this.lastFailed;
  }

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

  async apply(input: {
    operatorLabel: string;
    requestId?: string;
    confirm?: string;
  }): Promise<RetentionPlan> {
    if (input.confirm !== RETENTION_CONFIRM_TOKEN) {
      return {
        dryRun: false,
        generatedAt: new Date().toISOString(),
        policy: this.policy(),
        candidates: { terminalAudits: 0, usageEvents: 0, operatorEvents: 0 },
        notes: ["Apply rejected: missing or invalid confirmation token."],
        rejected: "CONFIRMATION_REQUIRED",
      };
    }

    const plan = await this.run(false);
    if (!plan.rejected) {
      await this.deps.operations.appendOperatorEvent({
        eventType: "retention_applied",
        operatorLabel: input.operatorLabel,
        requestId: input.requestId,
        objectType: "retention",
        afterState: {
          deleted: plan.deleted,
          policy: {
            batchLimit: plan.policy.batchLimit,
            hardCap: plan.policy.hardCap,
            auditTerminalDays: plan.policy.auditTerminalDays,
          },
        },
        result: "ok",
      });
    }
    return plan;
  }

  private async run(dryRun: boolean): Promise<RetentionPlan> {
    const p = this.policy();
    const cut = this.cutoffs(p);
    const db = this.deps.db.db;
    const limit = Math.min(Math.max(p.batchLimit, 1), p.hardCap);
    const notes = [
      "Active/non-terminal audits are never deleted.",
      "Payment intents and payment_events are never hard-deleted by retention.",
      "Payment-linked audits are never deleted.",
      "Controls and denylist are never deleted.",
      "batchLimit and hardCap bound rows per apply.",
      "Apply requires confirm=APPLY_RETENTION and holds an advisory lock.",
    ];

    const terminalAuditCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(audits)
      .where(
        and(
          inArray(audits.status, [...TERMINAL_STATUSES]),
          lt(audits.createdAt, cut.audit),
          sql`NOT EXISTS (SELECT 1 FROM payment_intents pi WHERE pi.audit_id = ${audits.id})`,
          sql`NOT EXISTS (SELECT 1 FROM payment_events pe WHERE pe.audit_id = ${audits.id})`,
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

    if (dryRun) {
      await this.deps.operations.appendOperatorEvent({
        eventType: "retention_dry_run",
        operatorLabel: "system",
        objectType: "retention",
        afterState: { candidates, policy: { batchLimit: p.batchLimit } },
        result: "dry_run",
      });
      this.lastFailed = false;
      return {
        dryRun: true,
        generatedAt: new Date().toISOString(),
        policy: p,
        candidates,
        notes,
      };
    }

    const started = Date.now();
    const pool = this.deps.db.pool;
    let lockClient: import("pg").PoolClient | null = null;
    try {
      lockClient = await pool.connect();
      const lockRes = await lockClient.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock($1, $2) AS locked",
        [RETENTION_LOCK_KEY1, RETENTION_LOCK_KEY2],
      );
      const lockHeld = lockRes.rows[0]?.locked === true;
      if (!lockHeld) {
        lockClient.release();
        lockClient = null;
        return {
          dryRun: false,
          generatedAt: new Date().toISOString(),
          policy: p,
          candidates,
          notes: [...notes, "Another retention apply holds the lock."],
          rejected: "LOCK_HELD",
        };
      }
    } catch {
      if (lockClient) {
        try {
          lockClient.release();
        } catch {
          // ignore
        }
        lockClient = null;
      }
      this.lastFailed = true;
      return {
        dryRun: false,
        generatedAt: new Date().toISOString(),
        policy: p,
        candidates,
        notes: [...notes, "Could not acquire retention advisory lock."],
        rejected: "LOCK_UNAVAILABLE",
      };
    }

    let deletedUsage = 0;
    let deletedOps = 0;
    let deletedAudits = 0;

    try {
      // Usage events — oldest first, transactional batch
      if (Date.now() - started < p.maxRuntimeMs) {
        await db.transaction(async (tx) => {
          const usageIds = await tx
            .select({ id: usageEvents.id })
            .from(usageEvents)
            .where(lt(usageEvents.createdAt, cut.usage))
            .orderBy(asc(usageEvents.createdAt))
            .limit(limit);
          if (usageIds.length > 0) {
            const ids = usageIds.map((r) => r.id);
            await tx.delete(usageEvents).where(inArray(usageEvents.id, ids));
            deletedUsage = ids.length;
          }
        });
      }

      if (Date.now() - started < p.maxRuntimeMs) {
        await db.transaction(async (tx) => {
          const opIds = await tx
            .select({ id: operatorEvents.id })
            .from(operatorEvents)
            .where(lt(operatorEvents.createdAt, cut.operator))
            .orderBy(asc(operatorEvents.createdAt))
            .limit(limit);
          if (opIds.length > 0) {
            const ids = opIds.map((r) => r.id);
            await tx.delete(operatorEvents).where(inArray(operatorEvents.id, ids));
            deletedOps = ids.length;
          }
        });
      }

      if (Date.now() - started < p.maxRuntimeMs) {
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
          .orderBy(asc(audits.createdAt))
          .limit(limit);

        for (const row of auditCandidates) {
          if (Date.now() - started >= p.maxRuntimeMs) break;
          try {
            await db.transaction(async (tx) => {
              await tx.delete(audits).where(eq(audits.id, row.id));
            });
            deletedAudits += 1;
          } catch {
            // FK race — skip
          }
        }
      }

      this.lastFailed = false;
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
    } catch (error) {
      this.lastFailed = true;
      this.deps.logger.warn(
        {
          event: "retention_apply_failed",
          err: error instanceof Error ? error.name : "error",
        },
        "Retention apply failed",
      );
      return {
        dryRun: false,
        generatedAt: new Date().toISOString(),
        policy: p,
        candidates,
        notes: [...notes, "Retention apply failed; partial progress may have committed."],
        rejected: "APPLY_FAILED",
      };
    } finally {
      if (lockClient) {
        try {
          await lockClient.query("SELECT pg_advisory_unlock($1, $2)", [
            RETENTION_LOCK_KEY1,
            RETENTION_LOCK_KEY2,
          ]);
        } catch {
          // ignore
        }
        try {
          lockClient.release();
        } catch {
          // ignore
        }
      }
    }
  }
}
