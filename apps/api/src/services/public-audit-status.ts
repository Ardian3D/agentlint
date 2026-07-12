import { AuditRepository, ReportRepository, type DatabaseClient } from "@agentlint/database";
import {
  DomainError,
  DomainErrorCode,
  publicAuditStatusViewSchema,
  toPublicProductStatus,
  type PublicAuditStatusView,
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

    return publicAuditStatusViewSchema.parse({
      schemaVersion: "public-audit-status-v1",
      publicHandle: audit.publicHandle,
      status: toPublicProductStatus(audit.status),
      auditStatus: audit.status,
      target: {
        displayUrl: audit.inputSnapshot.targetUrl,
        hostname,
      },
      createdAt: audit.createdAt,
      completedAt: audit.completedAt,
      reportReady: audit.status === "completed" && Boolean(report),
      errorCode: audit.errorCode,
    });
  }
}
