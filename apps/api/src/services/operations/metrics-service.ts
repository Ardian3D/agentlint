/**
 * Aggregate operational metrics (Phase 8).
 * No high-cardinality labels (hostname, auditId, publicHandle, wallet, tx).
 */

import { sql } from "drizzle-orm";
import {
  audits,
  paymentIntents,
  aiEnrichments,
  usageEvents,
  operatorEvents,
  type DatabaseClient,
} from "@agentlint/database";
import type { RedisClient } from "../../redis.js";
import {
  AUDIT_JOB_PENDING_KEY,
  AUDIT_JOB_PROCESSING_KEY,
  AUDIT_JOB_DEAD_KEY,
  AUDIT_JOB_OUTBOX_KEY,
} from "../audit-job-queue.js";
import type { OperationsService } from "./operations-service.js";

export type MetricsServiceDeps = {
  db: DatabaseClient;
  redis: RedisClient;
  operations: OperationsService;
};

export type OperationalMetrics = {
  generatedAt: string;
  controls: {
    acceptNewFreeAudits: boolean;
    acceptNewPaidAudits: boolean;
    executeQueuedAudits: boolean;
    aiEnrichmentEnabled: boolean;
    paymentIntakeEnabled: boolean;
    version: number;
  };
  audits: {
    byStatus: Record<string, number>;
    total: number;
  };
  payments: {
    byStatus: Record<string, number>;
    settledWithAudit: number;
    settledWithoutAudit: number;
  };
  ai: {
    byStatus: Record<string, number>;
    inputTokensSum: number;
    outputTokensSum: number;
    estimatedCostUsdSum: number | null;
  };
  queue: {
    pending: number;
    processing: number;
    dead: number;
    outbox: number;
  };
  operatorEventsRecent: number;
  usageEventsRecent: number;
};

async function countByStatus(
  db: DatabaseClient["db"],
  table: typeof audits | typeof paymentIntents | typeof aiEnrichments,
): Promise<Record<string, number>> {
  const rows = await db
    .select({
      status: table.status,
      count: sql<number>`count(*)::int`,
    })
    .from(table)
    .groupBy(table.status);
  const out: Record<string, number> = {};
  for (const row of rows) {
    out[String(row.status)] = Number(row.count) || 0;
  }
  return out;
}

export class MetricsService {
  constructor(private readonly deps: MetricsServiceDeps) {}

  async collect(): Promise<OperationalMetrics> {
    const controls = await this.deps.operations.getControls({ bypassCache: true });
    const db = this.deps.db.db;

    const [auditByStatus, paymentByStatus, aiByStatus] = await Promise.all([
      countByStatus(db, audits),
      countByStatus(db, paymentIntents),
      countByStatus(db, aiEnrichments),
    ]);

    const auditTotal = Object.values(auditByStatus).reduce((a, b) => a + b, 0);

    const settledWith = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentIntents)
      .where(sql`${paymentIntents.status} = 'settled' AND ${paymentIntents.auditId} IS NOT NULL`);
    const settledWithout = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentIntents)
      .where(sql`${paymentIntents.status} = 'settled' AND ${paymentIntents.publicHandle} IS NULL`);

    const aiTokens = await db
      .select({
        input: sql<number>`coalesce(sum(${aiEnrichments.inputTokens}), 0)::int`,
        output: sql<number>`coalesce(sum(${aiEnrichments.outputTokens}), 0)::int`,
        cost: sql<string | null>`sum(${aiEnrichments.estimatedCostUsd})::text`,
      })
      .from(aiEnrichments);

    const recentUsage = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(usageEvents)
      .where(sql`${usageEvents.createdAt} > now() - interval '24 hours'`);

    const recentOps = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(operatorEvents)
      .where(sql`${operatorEvents.createdAt} > now() - interval '24 hours'`);

    let queue = { pending: 0, processing: 0, dead: 0, outbox: 0 };
    try {
      const client = this.deps.redis.client;
      const [pending, processing, dead, outbox] = await Promise.all([
        client.llen(AUDIT_JOB_PENDING_KEY),
        client.llen(AUDIT_JOB_PROCESSING_KEY),
        client.llen(AUDIT_JOB_DEAD_KEY),
        client.llen(AUDIT_JOB_OUTBOX_KEY),
      ]);
      queue = {
        pending: pending ?? 0,
        processing: processing ?? 0,
        dead: dead ?? 0,
        outbox: outbox ?? 0,
      };
    } catch {
      // metrics best-effort for redis depths
    }

    const costRaw = aiTokens[0]?.cost;
    let estimatedCostUsdSum: number | null = null;
    if (costRaw != null && costRaw !== "") {
      const n = Number(costRaw);
      if (Number.isFinite(n)) estimatedCostUsdSum = n;
    }

    return {
      generatedAt: new Date().toISOString(),
      controls: {
        acceptNewFreeAudits: controls.acceptNewFreeAudits,
        acceptNewPaidAudits: controls.acceptNewPaidAudits,
        executeQueuedAudits: controls.executeQueuedAudits,
        aiEnrichmentEnabled: controls.aiEnrichmentEnabled,
        paymentIntakeEnabled: controls.paymentIntakeEnabled,
        version: controls.version,
      },
      audits: {
        byStatus: auditByStatus,
        total: auditTotal,
      },
      payments: {
        byStatus: paymentByStatus,
        settledWithAudit: Number(settledWith[0]?.count) || 0,
        settledWithoutAudit: Number(settledWithout[0]?.count) || 0,
      },
      ai: {
        byStatus: aiByStatus,
        inputTokensSum: Number(aiTokens[0]?.input) || 0,
        outputTokensSum: Number(aiTokens[0]?.output) || 0,
        estimatedCostUsdSum,
      },
      queue,
      operatorEventsRecent: Number(recentOps[0]?.count) || 0,
      usageEventsRecent: Number(recentUsage[0]?.count) || 0,
    };
  }

  /** Prometheus text exposition without high-cardinality labels. */
  toPrometheus(m: OperationalMetrics): string {
    const lines: string[] = [];
    const help = (name: string, text: string) => {
      lines.push(`# HELP ${name} ${text}`);
      lines.push(`# TYPE ${name} gauge`);
    };

    help("agentlint_controls_version", "Operational controls CAS version");
    lines.push(`agentlint_controls_version ${m.controls.version}`);

    help("agentlint_control_flag", "Operational control boolean as 0/1");
    for (const [k, v] of Object.entries({
      accept_new_free: m.controls.acceptNewFreeAudits,
      accept_new_paid: m.controls.acceptNewPaidAudits,
      execute_queued: m.controls.executeQueuedAudits,
      ai_enrichment: m.controls.aiEnrichmentEnabled,
      payment_intake: m.controls.paymentIntakeEnabled,
    })) {
      lines.push(`agentlint_control_flag{control="${k}"} ${v ? 1 : 0}`);
    }

    help("agentlint_audits", "Audit counts by status");
    for (const [status, count] of Object.entries(m.audits.byStatus)) {
      lines.push(`agentlint_audits{status="${status}"} ${count}`);
    }

    help("agentlint_payments", "Payment intent counts by status");
    for (const [status, count] of Object.entries(m.payments.byStatus)) {
      lines.push(`agentlint_payments{status="${status}"} ${count}`);
    }

    help("agentlint_ai_enrichments", "AI enrichment counts by status");
    for (const [status, count] of Object.entries(m.ai.byStatus)) {
      lines.push(`agentlint_ai_enrichments{status="${status}"} ${count}`);
    }

    help("agentlint_queue_depth", "Redis audit job queue depths");
    for (const [q, depth] of Object.entries(m.queue)) {
      lines.push(`agentlint_queue_depth{queue="${q}"} ${depth}`);
    }

    help("agentlint_ai_tokens", "Sum of AI tokens");
    lines.push(`agentlint_ai_tokens{direction="input"} ${m.ai.inputTokensSum}`);
    lines.push(`agentlint_ai_tokens{direction="output"} ${m.ai.outputTokensSum}`);

    if (m.ai.estimatedCostUsdSum != null) {
      help("agentlint_ai_estimated_cost_usd", "Sum of known estimated AI cost USD");
      lines.push(`agentlint_ai_estimated_cost_usd ${m.ai.estimatedCostUsdSum}`);
    }

    return lines.join("\n") + "\n";
  }
}
