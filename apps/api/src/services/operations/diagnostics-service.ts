/**
 * Safe failure diagnostics for operators (Phase 8).
 * Never returns secrets, raw target bodies, wallet signatures, or full URLs with query.
 */

import { desc, eq, sql } from "drizzle-orm";
import { audits, paymentIntents, aiEnrichments, type DatabaseClient } from "@agentlint/database";

export type FailureDiagnostics = {
  generatedAt: string;
  recentFailedAudits: Array<{
    status: string;
    errorCode: string | null;
    createdAt: string;
    // prefixes only
    auditIdPrefix: string;
    handlePrefix: string;
  }>;
  recentPaymentFailures: Array<{
    status: string;
    safeErrorCode: string | null;
    createdAt: string;
    requirementIdPrefix: string;
  }>;
  recentAiFailures: Array<{
    status: string;
    errorCode: string | null;
    createdAt: string;
    auditIdPrefix: string;
  }>;
  topAuditErrorCodes: Array<{ errorCode: string; count: number }>;
};

export class DiagnosticsService {
  constructor(private readonly db: DatabaseClient) {}

  async collect(limit = 20): Promise<FailureDiagnostics> {
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    const db = this.db.db;

    const failedAudits = await db
      .select({
        status: audits.status,
        errorCode: audits.errorCode,
        createdAt: audits.createdAt,
        id: audits.id,
        publicHandle: audits.publicHandle,
      })
      .from(audits)
      .where(sql`${audits.status} IN ('failed','rejected','timed_out')`)
      .orderBy(desc(audits.createdAt))
      .limit(safeLimit);

    const paymentFails = await db
      .select({
        status: paymentIntents.status,
        safeErrorCode: paymentIntents.safeErrorCode,
        createdAt: paymentIntents.createdAt,
        requirementId: paymentIntents.requirementId,
      })
      .from(paymentIntents)
      .where(sql`${paymentIntents.status} IN ('failed','expired','manual_review')`)
      .orderBy(desc(paymentIntents.createdAt))
      .limit(safeLimit);

    const aiFails = await db
      .select({
        status: aiEnrichments.status,
        errorCode: aiEnrichments.errorCode,
        createdAt: aiEnrichments.createdAt,
        auditId: aiEnrichments.auditId,
      })
      .from(aiEnrichments)
      .where(eq(aiEnrichments.status, "failed"))
      .orderBy(desc(aiEnrichments.createdAt))
      .limit(safeLimit);

    const topCodes = await db
      .select({
        errorCode: audits.errorCode,
        count: sql<number>`count(*)::int`,
      })
      .from(audits)
      .where(sql`${audits.errorCode} IS NOT NULL`)
      .groupBy(audits.errorCode)
      .orderBy(sql`count(*) DESC`)
      .limit(15);

    return {
      generatedAt: new Date().toISOString(),
      recentFailedAudits: failedAudits.map((r) => ({
        status: r.status,
        errorCode: r.errorCode,
        createdAt: r.createdAt.toISOString(),
        auditIdPrefix: r.id.slice(0, 8),
        handlePrefix: r.publicHandle.slice(0, 8),
      })),
      recentPaymentFailures: paymentFails.map((r) => ({
        status: r.status,
        safeErrorCode: r.safeErrorCode,
        createdAt: r.createdAt.toISOString(),
        requirementIdPrefix: r.requirementId.slice(0, 8),
      })),
      recentAiFailures: aiFails.map((r) => ({
        status: String(r.status),
        errorCode: r.errorCode,
        createdAt: r.createdAt.toISOString(),
        auditIdPrefix: r.auditId.slice(0, 8),
      })),
      topAuditErrorCodes: topCodes
        .filter((r) => r.errorCode)
        .map((r) => ({
          errorCode: r.errorCode as string,
          count: Number(r.count) || 0,
        })),
    };
  }
}
