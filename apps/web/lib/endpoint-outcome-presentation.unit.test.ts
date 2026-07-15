import { describe, expect, it } from "vitest";
import type { PublicReportView } from "@agentlint/shared";
import {
  gradeDescriptionForOutcome,
  isReadyLikeVerdict,
  reportShareSummary,
  scoreProductLabel,
} from "./endpoint-outcome-presentation";

const base: PublicReportView = {
  schemaVersion: "public-report-v1",
  publicHandle: "fixturehandle0000000001",
  status: "completed",
  auditStatus: "completed",
  visibility: "unlisted",
  target: { displayUrl: "https://example.com/x", hostname: "example.com" },
  score: {
    overall: 96,
    grade: "A",
    breakdown: {
      reliability: 85,
      apiCorrectness: 100,
      securityHygiene: 100,
      agentUsability: 100,
      marketplaceReadiness: 100,
      capsApplied: [],
      scoreVersion: "score-v1.1",
    },
    engineVersion: "audit-engine-v1",
    scoreVersion: "score-v1.1",
    deterministic: true,
    scoreLabel: "response_hygiene",
  },
  findings: [],
  limitations: [],
  samplingSummary: { sampleCount: 1, medianTotalMs: 10, p95TotalMs: 10 },
  endpointOutcome: {
    endpointOutcome: "not_found",
    readinessVerdict: "not_ready",
    outcomeLabel: "404 Not Found",
    outcomeExplanation: "The requested endpoint was not found.",
    httpStatusLabel: "404 Not Found",
    initialHttpStatus: 404,
    finalHttpStatus: 404,
    redirectCount: 0,
    outcomeReasonCode: "HTTP_404",
    scoreLabel: "response_hygiene",
    scoreMeaning: "Response hygiene is not a readiness claim.",
    legacyDerived: false,
  },
  ai: { status: "skipped", label: "advisory_non_scoring" },
  createdAt: "2026-07-11T00:00:00.000Z",
  completedAt: "2026-07-11T00:01:00.000Z",
  errorCode: null,
};

describe("endpoint outcome presentation", () => {
  it("does not claim Grade A readiness for 404", () => {
    expect(isReadyLikeVerdict("not_ready")).toBe(false);
    expect(scoreProductLabel("response_hygiene")).toBe("Response hygiene");
    expect(gradeDescriptionForOutcome("A", "response_hygiene")).not.toMatch(/^Strong readiness$/i);
    expect(gradeDescriptionForOutcome("A", "response_hygiene")).toMatch(/hygiene/i);
    expect(gradeDescriptionForOutcome("A", "response_hygiene")).toMatch(/not a readiness claim/i);
    const summary = reportShareSummary(base);
    expect(summary).toMatch(/NOT READY/i);
    expect(summary).toMatch(/404/);
    expect(summary).toMatch(/Response hygiene/i);
    expect(summary).not.toMatch(/Grade A readiness/i);
    expect(summary).not.toMatch(/API is ready/i);
  });

  it("ready endpoints keep readiness score label", () => {
    expect(scoreProductLabel("readiness_score")).toBe("Readiness score");
    expect(gradeDescriptionForOutcome("A", "readiness_score")).toMatch(/Strong readiness/i);
  });

  it("500 and 401 share summaries never claim Grade A readiness", () => {
    const server: PublicReportView = {
      ...base,
      endpointOutcome: {
        ...base.endpointOutcome!,
        endpointOutcome: "server_error",
        outcomeLabel: "500 Internal Server Error",
        outcomeExplanation: "The endpoint returned a server error.",
        httpStatusLabel: "500 Internal Server Error",
        initialHttpStatus: 500,
        finalHttpStatus: 500,
        outcomeReasonCode: "HTTP_500",
      },
    };
    const protectedReport: PublicReportView = {
      ...base,
      score: { ...base.score!, overall: 98 },
      endpointOutcome: {
        ...base.endpointOutcome!,
        endpointOutcome: "authentication_required",
        readinessVerdict: "protected",
        outcomeLabel: "401 Unauthorized",
        outcomeExplanation: "This endpoint requires authentication.",
        httpStatusLabel: "401 Unauthorized",
        initialHttpStatus: 401,
        finalHttpStatus: 401,
        outcomeReasonCode: "HTTP_401",
      },
    };
    expect(reportShareSummary(server)).toMatch(/NOT READY/i);
    expect(reportShareSummary(server)).toMatch(/500/);
    expect(reportShareSummary(server)).not.toMatch(/Grade A readiness/i);
    expect(reportShareSummary(protectedReport)).toMatch(/PROTECTED/i);
    expect(reportShareSummary(protectedReport)).toMatch(/Response hygiene/i);
  });
});
