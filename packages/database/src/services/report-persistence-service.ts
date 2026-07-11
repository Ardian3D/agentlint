import {
  DomainError,
  DomainErrorCode,
  type ReportJsonSnapshot,
  type ReportVisibility,
} from "@agentlint/shared";
import type { DatabaseClient } from "../client.js";
import { AuditRepository } from "../repositories/audit-repository.js";
import {
  ReportRepository,
  type FinalizeReportResult,
  type ReportRecord,
} from "../repositories/report-repository.js";
import { UsageEventRepository } from "../repositories/usage-event-repository.js";

export type ReportPersistenceServiceDeps = {
  client: DatabaseClient;
  hashSecret: string;
};

/**
 * Finalizes immutable report snapshots inside a transaction after validating
 * that the audit is completed and no report exists yet.
 */
export class ReportPersistenceService {
  constructor(private readonly deps: ReportPersistenceServiceDeps) {}

  async finalizeReport(
    auditId: string,
    reportSnapshot: ReportJsonSnapshot,
    options: { visibility?: ReportVisibility; publish?: boolean; emitUsageEvent?: boolean } = {},
  ): Promise<FinalizeReportResult> {
    return this.deps.client.transaction(async (tx) => {
      const audits = new AuditRepository(tx, this.deps.hashSecret);
      const reports = new ReportRepository(tx, this.deps.hashSecret);
      const usage = new UsageEventRepository(tx);

      const audit = await audits.findById(auditId);
      if (!audit) {
        throw new DomainError(DomainErrorCode.AUDIT_NOT_FOUND, "Audit not found", { auditId });
      }
      if (audit.status !== "completed") {
        throw new DomainError(
          DomainErrorCode.INVALID_STATE_TRANSITION,
          "Only completed audits can finalize a report",
          { status: audit.status },
        );
      }

      const result = await reports.finalize({
        auditId,
        reportSnapshot,
        visibility: options.visibility,
        publish: options.publish,
      });

      if (options.emitUsageEvent !== false) {
        await usage.append({
          auditId,
          eventName: "report.finalized",
          properties: {
            visibility: result.report.visibility,
            fixture: reportSnapshot.fixtureKind === "development_sample",
          },
        });
      }

      return result;
    });
  }

  async updateVisibility(
    auditId: string,
    visibility: ReportVisibility,
    options: { publish?: boolean } = {},
  ): Promise<ReportRecord> {
    return this.deps.client.transaction(async (tx) => {
      const reports = new ReportRepository(tx, this.deps.hashSecret);
      const usage = new UsageEventRepository(tx);
      const updated = await reports.updateVisibility(auditId, visibility, options);
      await usage.append({
        auditId,
        eventName: "report.visibility_changed",
        properties: { visibility },
      });
      return updated;
    });
  }
}
