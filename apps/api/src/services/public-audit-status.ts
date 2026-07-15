import { AuditRepository, ReportRepository, type DatabaseClient } from "@agentlint/database";
import {
  DomainError,
  DomainErrorCode,
  derivePublicEndpointOutcomeFromSnapshot,
  publicAuditStatusViewSchema,
  toPublicProductStatus,
  type PublicAuditStatusView,
  type ReportJsonSnapshot,
} from "@agentlint/shared";

export class PublicAuditStatusService {
  private readonly audits: AuditRepository;
  private readonly reports: ReportRepository;

  constructor(db: DatabaseClient, hashSecret: string) {
    this.audits = new AuditRepository(db.db, hashSecret);
    this.reports = new ReportRepository(db.db, hashSecret);
  }

  async getByPublicHandle(publicHandle: string): Promise<PublicAuditStatusView> {
    if (!publicHandle || publicHandle.length < 16 || publicHandle.length > 128) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, "Audit not found");
    }

    const audit = await this.audits.findByPublicHandle(publicHandle);
    if (!audit) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, "Audit not found");
    }

    const report = await this.reports.findByPublicSlug(publicHandle);
    if (report?.visibility === "private") {
      throw new DomainError(DomainErrorCode.NOT_FOUND, "Audit not found");
    }

    let hostname = "unavailable";
    try {
      hostname = new URL(audit.inputSnapshot.targetUrl).hostname;
    } catch {
      hostname = "unavailable";
    }

    const productStatus = toPublicProductStatus(audit.status);
    const reportReady = audit.status === "completed" && Boolean(report);
    let outcomeExtras: Partial<PublicAuditStatusView> = {};

    if (reportReady && report?.reportJson) {
      const snapshot = report.reportJson as ReportJsonSnapshot;
      if (
        snapshot &&
        typeof snapshot.overallScore === "number" &&
        Array.isArray(snapshot.findings)
      ) {
        const outcome = derivePublicEndpointOutcomeFromSnapshot({
          overallScore: snapshot.overallScore,
          findings: snapshot.findings,
          endpointOutcome: snapshot.endpointOutcome,
          readinessVerdict: snapshot.readinessVerdict,
          initialHttpStatus: snapshot.initialHttpStatus,
          finalHttpStatus: snapshot.finalHttpStatus,
          redirectCount: snapshot.redirectCount,
          outcomeReasonCode: snapshot.outcomeReasonCode,
        });
        outcomeExtras = {
          readinessVerdict: outcome.readinessVerdict,
          endpointOutcome: outcome.endpointOutcome,
          overallScore: snapshot.overallScore,
          grade: snapshot.grade,
          scoreLabel: outcome.scoreLabel,
        };
      }
    }

    return publicAuditStatusViewSchema.parse({
      schemaVersion: "public-audit-status-v1",
      publicHandle: audit.publicHandle,
      status: productStatus,
      auditStatus: audit.status,
      target: {
        displayUrl: audit.inputSnapshot.targetUrl,
        hostname,
      },
      createdAt: audit.createdAt,
      completedAt: audit.completedAt,
      reportReady,
      errorCode: audit.errorCode,
      ...outcomeExtras,
    });
  }
}
