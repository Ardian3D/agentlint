import type {
  AuditInputSnapshot,
  FindingDomain,
  ReportJsonSnapshot,
  ScoreBreakdown,
  Grade,
  ReportEndpointOutcomeFields,
} from "@agentlint/shared";
import { reportJsonSnapshotSchema } from "@agentlint/shared";
import { ENGINE_VERSION, SCORE_VERSION } from "../engine/versions.js";

export function buildReportSnapshot(input: {
  auditId: string;
  generatedAt: string;
  overallScore: number;
  grade: Grade;
  scoreBreakdown: ScoreBreakdown;
  hostname: string;
  displayUrl: string;
  inputSnapshot: AuditInputSnapshot;
  findings: FindingDomain[];
  limitations: string[];
  sampleCount: number;
  medianTotalMs: number | null;
  p95TotalMs: number | null;
  visibility?: ReportJsonSnapshot["visibility"];
  fixtureKind?: "development_sample";
  /** Deterministic endpoint outcome (optional for tests; production always sets). */
  endpointOutcomeFields?: ReportEndpointOutcomeFields;
}): ReportJsonSnapshot {
  return reportJsonSnapshotSchema.parse({
    schemaVersion: "report-v1",
    auditId: input.auditId,
    generatedAt: input.generatedAt,
    scoreVersion: input.scoreBreakdown.scoreVersion || SCORE_VERSION,
    engineVersion: ENGINE_VERSION,
    status: "completed",
    overallScore: input.overallScore,
    grade: input.grade,
    scoreBreakdown: input.scoreBreakdown,
    target: {
      hostname: input.hostname,
      displayUrl: input.displayUrl,
    },
    input: input.inputSnapshot,
    findings: input.findings,
    limitations: input.limitations,
    metrics: {
      sampleCount: input.sampleCount,
      medianTotalMs: input.medianTotalMs,
      p95TotalMs: input.p95TotalMs,
    },
    aiEnrichment: {
      status: "skipped",
      summary: null,
    },
    visibility: input.visibility ?? "unlisted",
    fixtureKind: input.fixtureKind,
    ...(input.endpointOutcomeFields
      ? {
          endpointOutcome: input.endpointOutcomeFields.endpointOutcome,
          readinessVerdict: input.endpointOutcomeFields.readinessVerdict,
          initialHttpStatus: input.endpointOutcomeFields.initialHttpStatus,
          finalHttpStatus: input.endpointOutcomeFields.finalHttpStatus,
          redirectCount: input.endpointOutcomeFields.redirectCount,
          outcomeReasonCode: input.endpointOutcomeFields.outcomeReasonCode,
        }
      : {}),
  });
}

export function estimateMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? null;
}

/** Approximate p95 from small n — labeled as estimate in limitations. */
export function estimateP95(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1);
  return s[Math.max(0, idx)] ?? null;
}
