import type {
  AiValidatedOutput,
  AuditDomain,
  AuditInputSnapshot,
  AuditLimitations,
  FindingDomain,
  ReportJsonSnapshot,
  ScoreBreakdown,
} from "@agentlint/shared";
import {
  aiValidatedOutputSchema,
  auditInputSnapshotSchema,
  auditLimitationsSchema,
  findingDomainSchema,
  reportJsonSnapshotSchema,
  scoreBreakdownSchema,
} from "@agentlint/shared";
import type { AuditRow } from "./schema/audits.js";
import type { FindingRow } from "./schema/findings.js";
import type { ReportRow } from "./schema/reports.js";

function toIso(value: Date | null | undefined): string | null {
  if (!value) return null;
  return value.toISOString();
}

function requireIso(value: Date): string {
  return value.toISOString();
}

export function mapAuditRow(row: AuditRow): AuditDomain {
  return {
    id: row.id,
    targetId: row.targetId,
    source: row.source,
    status: row.status,
    auditMode: row.auditMode,
    publicHandle: row.publicHandle,
    scoreVersion: row.scoreVersion,
    engineVersion: row.engineVersion,
    overallScore: row.overallScore,
    grade: row.grade,
    requestFingerprint: row.requestFingerprint,
    idempotencyKeyHash: row.idempotencyKeyHash,
    inputSnapshot: auditInputSnapshotSchema.parse(row.inputSnapshot),
    scoreBreakdown: row.scoreBreakdown ? scoreBreakdownSchema.parse(row.scoreBreakdown) : null,
    limitations: auditLimitationsSchema.parse(row.limitations ?? []),
    errorCode: row.errorCode,
    startedAt: toIso(row.startedAt),
    completedAt: toIso(row.completedAt),
    createdAt: requireIso(row.createdAt),
    updatedAt: requireIso(row.updatedAt),
  };
}

export function mapFindingRow(row: FindingRow): FindingDomain & { id: string; auditId: string } {
  const domain = findingDomainSchema.parse({
    findingKey: row.findingKey,
    checkId: row.checkId,
    severity: row.severity,
    category: row.category,
    title: row.title,
    summary: row.summary,
    evidence: row.evidence,
    remediation: row.remediation,
    penalty: row.penalty,
    confidence: row.confidence,
    source: row.source,
    references: row.references ?? [],
  });
  return { id: row.id, auditId: row.auditId, ...domain };
}

export function mapReportRow(row: ReportRow): {
  id: string;
  auditId: string;
  publicSlug: string;
  visibility: ReportRow["visibility"];
  badgeTokenHash: string | null;
  reportJson: ReportJsonSnapshot;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
} {
  return {
    id: row.id,
    auditId: row.auditId,
    publicSlug: row.publicSlug,
    visibility: row.visibility,
    badgeTokenHash: row.badgeTokenHash,
    reportJson: reportJsonSnapshotSchema.parse(row.reportJson),
    publishedAt: toIso(row.publishedAt),
    createdAt: requireIso(row.createdAt),
    updatedAt: requireIso(row.updatedAt),
  };
}

export function parseInputSnapshot(value: unknown): AuditInputSnapshot {
  return auditInputSnapshotSchema.parse(value);
}

export function parseScoreBreakdown(value: unknown): ScoreBreakdown {
  return scoreBreakdownSchema.parse(value);
}

export function parseLimitations(value: unknown): AuditLimitations {
  return auditLimitationsSchema.parse(value);
}

export function parseAiValidatedOutput(value: unknown): AiValidatedOutput {
  return aiValidatedOutputSchema.parse(value);
}

export function parseReportSnapshot(value: unknown): ReportJsonSnapshot {
  return reportJsonSnapshotSchema.parse(value);
}
