import { describe, expect, it } from "vitest";
import { composePublicReportView } from "./public-report-read-model.js";
import type { ReportJsonSnapshot } from "@agentlint/shared";

const baseSnapshot: ReportJsonSnapshot = {
  schemaVersion: "report-v1",
  auditId: "11111111-1111-4111-8111-111111111111",
  generatedAt: "2026-07-11T00:00:00.000Z",
  scoreVersion: "score-v1",
  engineVersion: "audit-engine-v1",
  status: "completed",
  overallScore: 99,
  grade: "A",
  scoreBreakdown: {
    reliability: 30,
    apiCorrectness: 20,
    securityHygiene: 20,
    agentUsability: 15,
    marketplaceReadiness: 14,
    capsApplied: [],
    scoreVersion: "score-v1",
  },
  target: {
    hostname: "example.com",
    displayUrl: "https://example.com/api/agent",
  },
  input: {
    targetUrl: "https://example.com/api/agent",
    requestMethod: "GET",
    requestBodyPresent: false,
    jsonSchemaPresent: false,
    auditMode: "passive_public",
    source: "web",
  },
  findings: [
    {
      findingKey: "http.content_type.present.v1",
      checkId: "http.content_type.present.v1",
      severity: "info",
      category: "api_correctness",
      title: "Content type present",
      summary: "Response includes a content type.",
      evidence: [{ label: "content-type", value: "application/json", redacted: false }],
      remediation: "Keep returning application/json.",
      penalty: 0,
      confidence: "high",
      source: "deterministic",
      references: [],
    },
  ],
  limitations: ["Passive public audit only."],
  metrics: { sampleCount: 3, medianTotalMs: 100, p95TotalMs: 150 },
  aiEnrichment: { status: "skipped" },
  visibility: "unlisted",
};

describe("composePublicReportView", () => {
  it("composes completed report without exposing audit UUID", () => {
    const view = composePublicReportView({
      publicHandle: "abcdefghijklmnopqrstuv",
      auditStatus: "completed",
      visibility: "unlisted",
      createdAt: "2026-07-11T00:00:00.000Z",
      completedAt: "2026-07-11T00:01:00.000Z",
      errorCode: null,
      displayUrl: "https://example.com/api/agent",
      hostname: "example.com",
      limitations: [],
      snapshot: baseSnapshot,
      ai: null,
    });

    expect(view.schemaVersion).toBe("public-report-v1");
    expect(view.score?.overall).toBe(99);
    expect(view.score?.grade).toBe("A");
    expect(view.score?.deterministic).toBe(true);
    expect(view.findings[0]).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(view.findings[0], "penalty")).toBe(false);
    expect(JSON.stringify(view)).not.toContain(baseSnapshot.auditId);
    expect(view.ai.status).toBe("not_requested");
  });

  it("AI completed does not change score", () => {
    const view = composePublicReportView({
      publicHandle: "abcdefghijklmnopqrstuv",
      auditStatus: "completed",
      visibility: "unlisted",
      createdAt: "2026-07-11T00:00:00.000Z",
      completedAt: "2026-07-11T00:01:00.000Z",
      errorCode: null,
      displayUrl: "https://example.com/api/agent",
      hostname: "example.com",
      limitations: [],
      snapshot: baseSnapshot,
      ai: {
        status: "completed",
        validatedOutput: {
          schemaVersion: "ai-enrichment-v1",
          executiveSummary: "Looks healthy overall.",
          topPriorities: [
            {
              findingKey: "none",
              rationale: "No critical issues.",
              suggestedAction: "Keep monitoring.",
            },
          ],
          strengths: ["Reachable"],
          implementationPlan: [
            {
              order: 1,
              findingKeys: ["none"],
              action: "Maintain quality",
              expectedBenefit: "Stable readiness",
            },
          ],
          limitationsNote: "Advisory only.",
        },
      },
    });

    expect(view.score?.overall).toBe(99);
    expect(view.score?.grade).toBe("A");
    expect(view.ai.status).toBe("completed");
    expect(view.ai.output?.executiveSummary).toMatch(/healthy/i);
  });

  it("processing status has null score", () => {
    const view = composePublicReportView({
      publicHandle: "abcdefghijklmnopqrstuv",
      auditStatus: "running",
      visibility: "unlisted",
      createdAt: "2026-07-11T00:00:00.000Z",
      completedAt: null,
      errorCode: null,
      displayUrl: "https://example.com/api/agent",
      hostname: "example.com",
      limitations: [],
      snapshot: null,
      ai: null,
    });
    expect(view.status).toBe("processing");
    expect(view.score).toBeNull();
    expect(view.findings).toEqual([]);
  });

  it("free audit report has no payment proof section data", () => {
    const view = composePublicReportView({
      publicHandle: "abcdefghijklmnopqrstuv",
      auditStatus: "completed",
      visibility: "unlisted",
      createdAt: "2026-07-11T00:00:00.000Z",
      completedAt: "2026-07-11T00:01:00.000Z",
      errorCode: null,
      displayUrl: "https://example.com/api/agent",
      hostname: "example.com",
      limitations: [],
      snapshot: baseSnapshot,
      ai: null,
      paymentProof: null,
    });
    expect(view.paymentProof).toBeNull();
    expect(view.score?.overall).toBe(99);
  });

  it("paid settled report shows payment proof without changing score", () => {
    const proof = {
      schemaVersion: "payment-proof-v1" as const,
      status: "settled" as const,
      networkLabel: "X Layer testnet",
      testnet: true as const,
      assetSymbol: "USD₮0",
      amountDisplay: "0.01 USD₮0",
      recipientSummary: "0x1111…1111",
      txHashDisplay: "0xabcd…6789",
      explorerUrl:
        "https://www.oklink.com/x-layer-testnet/tx/0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
    };
    const view = composePublicReportView({
      publicHandle: "abcdefghijklmnopqrstuv",
      auditStatus: "completed",
      visibility: "unlisted",
      createdAt: "2026-07-11T00:00:00.000Z",
      completedAt: "2026-07-11T00:01:00.000Z",
      errorCode: null,
      displayUrl: "https://example.com/api/agent",
      hostname: "example.com",
      limitations: [],
      snapshot: baseSnapshot,
      ai: null,
      paymentProof: proof,
    });
    expect(view.paymentProof?.explorerUrl).toContain("x-layer-testnet/tx/");
    expect(view.score?.overall).toBe(99);
    expect(view.score?.grade).toBe("A");
    expect(view.findings).toHaveLength(1);
    const blob = JSON.stringify(view);
    expect(blob).not.toContain("intentId");
    expect(blob).not.toContain("authorizationFingerprint");
    expect(blob).not.toContain(baseSnapshot.auditId);
  });
});
