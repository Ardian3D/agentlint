/**
 * Protected operator economics (Phase 8 closure).
 * Aggregate + bounded per-audit views without target/wallet/handle leakage.
 * Testnet payment amounts are labeled non-monetary.
 */

import { createHash } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { audits, paymentIntents, aiEnrichments, type DatabaseClient } from "@agentlint/database";

export type EconomicsServiceDeps = {
  db: DatabaseClient;
  hashSecret: string;
};

export type AggregateEconomics = {
  generatedAt: string;
  disclaimer: {
    testnetPayments: "TESTNET ONLY — not fiat revenue; no real monetary-value claim";
    aiCost: "estimated_cost_usd only when stored and finite; never fabricated FX/profit/gas";
  };
  audits: {
    completedCount: number;
    freeCount: number;
    paidCount: number;
    totalCount: number;
  };
  ai: {
    inputTokensSum: number;
    outputTokensSum: number;
    estimatedCostUsdTotal: number | null;
    estimatedCostUsdPerCompletedAudit: number | null;
  };
  payments: {
    byNetworkAssetAmount: Array<{
      network: string;
      assetSymbol: string;
      amountBaseUnits: string;
      count: number;
      testnet: true;
      monetaryClaim: false;
    }>;
    settledPaidAuditCount: number;
    settledWithoutAuditCount: number;
    averageSettlementToAuditLatencyMs: number | null;
  };
  timing: {
    averageQueueWaitMs: number | null;
    averageExecutionDurationMs: number | null;
  };
};

export type PerAuditEconomicsRow = {
  operationRef: string;
  source: "free" | "paid" | "unknown";
  status: string;
  durationMs: number | null;
  queueWaitMs: number | null;
  aiInputTokens: number | null;
  aiOutputTokens: number | null;
  estimatedAiCostUsd: number | null;
  paymentNetwork: string | null;
  paymentAsset: string | null;
  paymentAmountBaseUnits: string | null;
  testnet: boolean;
  createdAt: string;
  completedAt: string | null;
};

export class EconomicsService {
  constructor(private readonly deps: EconomicsServiceDeps) {}

  private opRef(auditId: string): string {
    return createHash("sha256")
      .update(`${this.deps.hashSecret}:op:${auditId}`)
      .digest("base64url")
      .slice(0, 16);
  }

  async collectAggregate(): Promise<AggregateEconomics> {
    const db = this.deps.db.db;

    const byStatus = await db
      .select({
        status: audits.status,
        source: audits.source,
        count: sql<number>`count(*)::int`,
      })
      .from(audits)
      .groupBy(audits.status, audits.source);

    let totalCount = 0;
    let completedCount = 0;
    let freeCount = 0;
    let paidCount = 0;
    for (const row of byStatus) {
      const n = Number(row.count) || 0;
      totalCount += n;
      if (row.status === "completed") completedCount += n;
      if (row.source === "okx_a2mcp") paidCount += n;
      else freeCount += n;
    }

    const aiTokens = await db
      .select({
        input: sql<number>`coalesce(sum(${aiEnrichments.inputTokens}), 0)::int`,
        output: sql<number>`coalesce(sum(${aiEnrichments.outputTokens}), 0)::int`,
        cost: sql<string | null>`sum(${aiEnrichments.estimatedCostUsd})::text`,
      })
      .from(aiEnrichments);

    const paymentGroups = await db
      .select({
        network: paymentIntents.network,
        assetSymbol: paymentIntents.assetSymbol,
        amountBaseUnits: paymentIntents.amountBaseUnits,
        count: sql<number>`count(*)::int`,
      })
      .from(paymentIntents)
      .where(eq(paymentIntents.status, "settled"))
      .groupBy(paymentIntents.network, paymentIntents.assetSymbol, paymentIntents.amountBaseUnits);

    const settledWith = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentIntents)
      .where(sql`${paymentIntents.status} = 'settled' AND ${paymentIntents.auditId} IS NOT NULL`);

    const settledWithout = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(paymentIntents)
      .where(sql`${paymentIntents.status} = 'settled' AND ${paymentIntents.publicHandle} IS NULL`);

    const latRows = await db
      .select({
        avgMs: sql<string | null>`avg(
          extract(epoch from (${audits.createdAt} - ${paymentIntents.settledAt})) * 1000
        )::text`,
      })
      .from(paymentIntents)
      .innerJoin(audits, eq(paymentIntents.auditId, audits.id))
      .where(sql`${paymentIntents.status} = 'settled' AND ${paymentIntents.settledAt} IS NOT NULL`);

    const durationRows = await db
      .select({
        avgExec: sql<string | null>`avg(
          extract(epoch from (${audits.completedAt} - ${audits.startedAt})) * 1000
        )::text`,
        avgWait: sql<string | null>`avg(
          extract(epoch from (${audits.startedAt} - ${audits.createdAt})) * 1000
        )::text`,
      })
      .from(audits)
      .where(
        sql`${audits.status} = 'completed' AND ${audits.completedAt} IS NOT NULL AND ${audits.startedAt} IS NOT NULL`,
      );

    const costRaw = aiTokens[0]?.cost;
    let estimatedCostUsdTotal: number | null = null;
    if (costRaw != null && costRaw !== "") {
      const n = Number(costRaw);
      if (Number.isFinite(n)) estimatedCostUsdTotal = n;
    }
    let estimatedCostUsdPerCompletedAudit: number | null = null;
    if (estimatedCostUsdTotal != null && completedCount > 0) {
      estimatedCostUsdPerCompletedAudit = estimatedCostUsdTotal / completedCount;
    }

    const parseAvg = (v: string | null | undefined): number | null => {
      if (v == null || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(n) : null;
    };

    return {
      generatedAt: new Date().toISOString(),
      disclaimer: {
        testnetPayments: "TESTNET ONLY — not fiat revenue; no real monetary-value claim",
        aiCost: "estimated_cost_usd only when stored and finite; never fabricated FX/profit/gas",
      },
      audits: {
        completedCount,
        freeCount,
        paidCount,
        totalCount,
      },
      ai: {
        inputTokensSum: Number(aiTokens[0]?.input) || 0,
        outputTokensSum: Number(aiTokens[0]?.output) || 0,
        estimatedCostUsdTotal,
        estimatedCostUsdPerCompletedAudit,
      },
      payments: {
        byNetworkAssetAmount: paymentGroups.map((g) => ({
          network: g.network,
          assetSymbol: g.assetSymbol,
          amountBaseUnits: g.amountBaseUnits,
          count: Number(g.count) || 0,
          testnet: true as const,
          monetaryClaim: false as const,
        })),
        settledPaidAuditCount: Number(settledWith[0]?.count) || 0,
        settledWithoutAuditCount: Number(settledWithout[0]?.count) || 0,
        averageSettlementToAuditLatencyMs: parseAvg(latRows[0]?.avgMs),
      },
      timing: {
        averageQueueWaitMs: parseAvg(durationRows[0]?.avgWait),
        averageExecutionDurationMs: parseAvg(durationRows[0]?.avgExec),
      },
    };
  }

  async listPerAudit(limit = 50): Promise<PerAuditEconomicsRow[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const db = this.deps.db.db;

    const rows = await db
      .select({
        id: audits.id,
        source: audits.source,
        status: audits.status,
        createdAt: audits.createdAt,
        startedAt: audits.startedAt,
        completedAt: audits.completedAt,
      })
      .from(audits)
      .orderBy(desc(audits.createdAt))
      .limit(safeLimit);

    const out: PerAuditEconomicsRow[] = [];
    for (const r of rows) {
      const ai = await db
        .select({
          input: aiEnrichments.inputTokens,
          output: aiEnrichments.outputTokens,
          cost: aiEnrichments.estimatedCostUsd,
        })
        .from(aiEnrichments)
        .where(eq(aiEnrichments.auditId, r.id))
        .limit(1);

      const pay = await db
        .select({
          network: paymentIntents.network,
          asset: paymentIntents.assetSymbol,
          amount: paymentIntents.amountBaseUnits,
        })
        .from(paymentIntents)
        .where(eq(paymentIntents.auditId, r.id))
        .limit(1);

      const src = String(r.source ?? "unknown").toLowerCase();
      const source: PerAuditEconomicsRow["source"] =
        src === "okx_a2mcp" ? "paid" : src === "web" || src === "internal" ? "free" : "unknown";

      let durationMs: number | null = null;
      let queueWaitMs: number | null = null;
      if (r.startedAt && r.completedAt) {
        durationMs = Math.max(0, r.completedAt.getTime() - r.startedAt.getTime());
      }
      if (r.startedAt) {
        queueWaitMs = Math.max(0, r.startedAt.getTime() - r.createdAt.getTime());
      }

      const costRaw = ai[0]?.cost != null ? String(ai[0].cost) : null;
      let estimatedAiCostUsd: number | null = null;
      if (costRaw != null) {
        const n = Number(costRaw);
        if (Number.isFinite(n)) estimatedAiCostUsd = n;
      }

      out.push({
        operationRef: this.opRef(r.id),
        source,
        status: r.status,
        durationMs,
        queueWaitMs,
        aiInputTokens: ai[0]?.input ?? null,
        aiOutputTokens: ai[0]?.output ?? null,
        estimatedAiCostUsd,
        paymentNetwork: pay[0]?.network ?? null,
        paymentAsset: pay[0]?.asset ?? null,
        paymentAmountBaseUnits: pay[0]?.amount ?? null,
        testnet: true,
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      });
    }
    return out;
  }
}
