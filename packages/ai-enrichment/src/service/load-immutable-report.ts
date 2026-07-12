import { AuditRepository, ReportRepository, type Database } from "@agentlint/database";
import {
  DomainError,
  DomainErrorCode,
  reportJsonSnapshotSchema,
  type ReportJsonSnapshot,
} from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "../provider/errors.js";

export type LoadImmutableReportDeps = {
  db: Database;
  hashSecret: string;
};

/**
 * Load the single immutable report snapshot for an audit from the database.
 * Caller-supplied ReportJsonSnapshot is never accepted here.
 */
export async function loadImmutableReportForEnrichment(
  deps: LoadImmutableReportDeps,
  auditId: string,
): Promise<ReportJsonSnapshot> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(auditId)) {
    throw new AiProviderError(AiErrorCode.AI_INTERNAL, "Invalid auditId", { retryable: false });
  }

  const audits = new AuditRepository(deps.db, deps.hashSecret);
  const reports = new ReportRepository(deps.db, deps.hashSecret);

  const audit = await audits.findById(auditId);
  if (!audit) {
    throw new AiProviderError(AiErrorCode.AI_AUDIT_NOT_FOUND, "Audit not found", {
      retryable: false,
    });
  }
  if (audit.status !== "completed") {
    throw new AiProviderError(
      AiErrorCode.AI_AUDIT_NOT_COMPLETED,
      "Only completed deterministic audits can be enriched",
      { retryable: false },
    );
  }

  const reportRow = await reports.findByAuditId(auditId);
  if (!reportRow) {
    throw new AiProviderError(
      AiErrorCode.AI_REPORT_NOT_FOUND,
      "Immutable report not found for audit",
      { retryable: false },
    );
  }

  const parsed = reportJsonSnapshotSchema.safeParse(reportRow.reportJson);
  if (!parsed.success) {
    throw new AiProviderError(
      AiErrorCode.AI_REPORT_INVALID,
      "Persisted report_json failed schema validation",
      { retryable: false },
    );
  }

  const snapshot = parsed.data;
  if (snapshot.auditId !== auditId) {
    throw new AiProviderError(
      AiErrorCode.AI_REPORT_AUDIT_MISMATCH,
      "Persisted report auditId does not match request",
      { retryable: false },
    );
  }
  if (snapshot.status !== "completed") {
    throw new AiProviderError(
      AiErrorCode.AI_AUDIT_NOT_COMPLETED,
      "Persisted report is not completed",
      { retryable: false },
    );
  }

  // Cross-check deterministic score fields against audit row (source of truth for status/score).
  if (audit.overallScore != null && snapshot.overallScore !== audit.overallScore) {
    throw new AiProviderError(
      AiErrorCode.AI_REPORT_INVALID,
      "Report overallScore does not match completed audit",
      { retryable: false },
    );
  }
  if (audit.grade != null && snapshot.grade !== audit.grade) {
    throw new AiProviderError(
      AiErrorCode.AI_REPORT_INVALID,
      "Report grade does not match completed audit",
      { retryable: false },
    );
  }

  return snapshot;
}

export function mapLoadError(error: unknown): AiProviderError {
  if (error instanceof AiProviderError) return error;
  if (error instanceof DomainError) {
    if (error.code === DomainErrorCode.NOT_FOUND) {
      return new AiProviderError(AiErrorCode.AI_AUDIT_NOT_FOUND, "Audit not found", {
        retryable: false,
      });
    }
  }
  return new AiProviderError(AiErrorCode.AI_INTERNAL, "Failed to load immutable report", {
    retryable: false,
  });
}
