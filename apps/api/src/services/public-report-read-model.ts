/**
 * Read-time composition of immutable deterministic report + optional AI enrichment.
 * Never mutates report_json. Never exposes internal IDs or raw secrets.
 */

import {
  AiEnrichmentRepository,
  AuditRepository,
  ReportRepository,
  type DatabaseClient,
} from "@agentlint/database";
import {
  DomainError,
  DomainErrorCode,
  publicReportViewSchema,
  toPublicProductStatus,
  type FindingDomain,
  type PublicAiView,
  type PublicFinding,
  type PublicReportView,
  type ReportJsonSnapshot,
} from "@agentlint/shared";

export type PublicReportReadModelDeps = {
  db: DatabaseClient;
  hashSecret: string;
};

function toPublicFinding(f: FindingDomain): PublicFinding {
  return {
    findingKey: f.findingKey,
    checkId: f.checkId,
    severity: f.severity,
    category: f.category,
    title: f.title,
    summary: f.summary,
    evidence: f.evidence,
    remediation: f.remediation,
    confidence: f.confidence,
    source: f.source,
    references: f.references ?? [],
  };
}

function composeAiView(
  enrichment: {
    status: "pending" | "completed" | "failed" | "skipped";
    validatedOutput: PublicAiView["output"] | null;
  } | null,
): PublicAiView {
  if (!enrichment) {
    return { status: "not_requested", label: "advisory_non_scoring" };
  }
  if (enrichment.status === "completed" && enrichment.validatedOutput) {
    return {
      status: "completed",
      label: "advisory_non_scoring",
      output: enrichment.validatedOutput,
    };
  }
  return {
    status: enrichment.status,
    label: "advisory_non_scoring",
  };
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname || "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * Pure composition helper for unit tests and the read service.
 * Deterministic score/grade/findings come only from the immutable snapshot.
 */
export function composePublicReportView(params: {
  publicHandle: string;
  auditStatus: PublicReportView["auditStatus"];
  visibility: "private" | "unlisted" | "public";
  createdAt: string;
  completedAt: string | null;
  errorCode: string | null;
  displayUrl: string;
  hostname: string;
  serviceName?: string;
  limitations: string[];
  snapshot: ReportJsonSnapshot | null;
  ai: {
    status: "pending" | "completed" | "failed" | "skipped";
    validatedOutput: PublicAiView["output"] | null;
  } | null;
}): PublicReportView {
  const productStatus = toPublicProductStatus(params.auditStatus);
  const snapshot = params.snapshot;
  const completed = productStatus === "completed" && snapshot;

  const view: PublicReportView = {
    schemaVersion: "public-report-v1",
    publicHandle: params.publicHandle,
    status: productStatus,
    auditStatus: params.auditStatus,
    visibility: params.visibility,
    target: {
      displayUrl: completed ? snapshot.target.displayUrl : params.displayUrl,
      hostname: completed ? snapshot.target.hostname : params.hostname,
      serviceName: completed ? snapshot.input.serviceName : params.serviceName,
    },
    score: completed
      ? {
          overall: snapshot.overallScore,
          grade: snapshot.grade,
          breakdown: snapshot.scoreBreakdown,
          engineVersion: snapshot.engineVersion,
          scoreVersion: snapshot.scoreVersion,
          deterministic: true as const,
        }
      : null,
    findings: completed ? snapshot.findings.map(toPublicFinding) : [],
    limitations:
      completed && snapshot.limitations.length > 0
        ? snapshot.limitations
        : params.limitations.length > 0
          ? params.limitations
          : [
              "This is a passive public readiness audit, not a penetration test.",
              "No authenticated routes were tested.",
              "No destructive checks were performed.",
            ],
    samplingSummary: completed
      ? {
          sampleCount: snapshot.metrics.sampleCount,
          medianTotalMs: snapshot.metrics.medianTotalMs,
          p95TotalMs: snapshot.metrics.p95TotalMs,
        }
      : null,
    ai: composeAiView(params.ai),
    generatedAt: completed ? snapshot.generatedAt : undefined,
    createdAt: params.createdAt,
    completedAt: params.completedAt,
    errorCode: params.errorCode,
  };

  return publicReportViewSchema.parse(view);
}

export class PublicReportReadService {
  private readonly audits: AuditRepository;
  private readonly reports: ReportRepository;
  private readonly ai: AiEnrichmentRepository;

  constructor(deps: PublicReportReadModelDeps) {
    this.audits = new AuditRepository(deps.db.db, deps.hashSecret);
    this.reports = new ReportRepository(deps.db.db, deps.hashSecret);
    this.ai = new AiEnrichmentRepository(deps.db.db);
  }

  /**
   * Load public report by opaque handle.
   * Private reports are denied. Unlisted/public require the correct handle.
   * Read-only — never writes report_json.
   */
  async getByPublicHandle(publicHandle: string): Promise<PublicReportView> {
    if (!publicHandle || publicHandle.length < 16 || publicHandle.length > 128) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, "Report not found");
    }

    const audit = await this.audits.findByPublicHandle(publicHandle);
    if (!audit) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, "Report not found");
    }

    const reportBySlug = await this.reports.findByPublicSlug(publicHandle);
    const reportRecord = reportBySlug ?? (await this.reports.findByAuditId(audit.id));

    if (reportRecord?.visibility === "private") {
      throw new DomainError(DomainErrorCode.NOT_FOUND, "Report not found");
    }

    // Unlisted access requires the opaque handle to match the report slug when present
    if (
      reportRecord &&
      reportRecord.visibility === "unlisted" &&
      reportRecord.publicSlug !== publicHandle
    ) {
      throw new DomainError(DomainErrorCode.NOT_FOUND, "Report not found");
    }

    const visibility = reportRecord?.visibility ?? "unlisted";
    const enrichment = await this.ai.findByAuditId(audit.id);

    return composePublicReportView({
      publicHandle: audit.publicHandle,
      auditStatus: audit.status,
      visibility,
      createdAt: audit.createdAt,
      completedAt: audit.completedAt,
      errorCode: audit.errorCode,
      displayUrl: audit.inputSnapshot.targetUrl,
      hostname: safeHostname(audit.inputSnapshot.targetUrl),
      serviceName: audit.inputSnapshot.serviceName,
      limitations: audit.limitations,
      snapshot: reportRecord && audit.status === "completed" ? reportRecord.reportJson : null,
      ai: enrichment
        ? {
            status: enrichment.status,
            validatedOutput: enrichment.validatedOutput,
          }
        : null,
    });
  }
}
