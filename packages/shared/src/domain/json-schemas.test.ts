import { describe, expect, it } from "vitest";
import {
  aiValidatedOutputSchema,
  auditInputSnapshotSchema,
  findingEvidenceSchema,
  reportJsonSnapshotSchema,
  scoreBreakdownSchema,
  usageEventPropertiesSchema,
} from "./json-schemas.js";

describe("json schemas", () => {
  it("validates score breakdown", () => {
    const value = scoreBreakdownSchema.parse({
      reliability: 20,
      apiCorrectness: 18,
      securityHygiene: 20,
      agentUsability: 12,
      marketplaceReadiness: 10,
      capsApplied: [],
      scoreVersion: "score-v1",
    });
    expect(value.scoreVersion).toBe("score-v1");
  });

  it("requires evidence redacted flag", () => {
    expect(() => findingEvidenceSchema.parse([{ label: "x", value: "y" }])).toThrow();
    expect(
      findingEvidenceSchema.parse([{ label: "status", value: "200", redacted: false }]),
    ).toHaveLength(1);
  });

  it("validates audit input snapshot", () => {
    const snap = auditInputSnapshotSchema.parse({
      targetUrl: "https://example.com/api/agent",
      auditMode: "passive_public",
      source: "web",
    });
    expect(snap.requestMethod).toBe("GET");
  });

  it("rejects usage properties with forbidden keys", () => {
    expect(() => usageEventPropertiesSchema.parse({ ip: "1.2.3.4" })).toThrow();
    expect(usageEventPropertiesSchema.parse({ source: "web", sample: true })).toEqual({
      source: "web",
      sample: true,
    });
  });

  it("validates report snapshot schema version", () => {
    const report = reportJsonSnapshotSchema.parse({
      schemaVersion: "report-v1",
      auditId: "11111111-1111-4111-8111-111111111111",
      generatedAt: new Date().toISOString(),
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v0-shell",
      status: "completed",
      overallScore: 82,
      grade: "B",
      scoreBreakdown: {
        reliability: 22,
        apiCorrectness: 18,
        securityHygiene: 20,
        agentUsability: 12,
        marketplaceReadiness: 10,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
      target: {
        hostname: "example.com",
        displayUrl: "https://example.com/api/agent",
      },
      input: {
        targetUrl: "https://example.com/api/agent",
        auditMode: "passive_public",
        source: "internal",
      },
      findings: [],
      limitations: ["Sample development fixture only."],
      metrics: { sampleCount: 0, medianTotalMs: null, p95TotalMs: null },
      aiEnrichment: { status: "skipped" },
      visibility: "unlisted",
    });
    expect(report.schemaVersion).toBe("report-v1");
  });

  it("validates Phase 5 ai-enrichment-v1 output and rejects score fields", () => {
    const valid = aiValidatedOutputSchema.parse({
      schemaVersion: "ai-enrichment-v1",
      executiveSummary: "Summary of findings only.",
      topPriorities: [
        {
          findingKey: "response.json.valid.v1:sample_0",
          rationale: "High impact correctness issue.",
          suggestedAction: "Return valid JSON.",
        },
      ],
      strengths: ["Reliability samples completed."],
      implementationPlan: [
        {
          order: 1,
          findingKeys: ["response.json.valid.v1:sample_0"],
          action: "Fix JSON serialization.",
          expectedBenefit: "Agents can parse responses.",
        },
      ],
      limitationsNote: "Advisory only; does not change scores.",
    });
    expect(valid.schemaVersion).toBe("ai-enrichment-v1");
    expect(() =>
      aiValidatedOutputSchema.parse({
        ...valid,
        overallScore: 100,
      }),
    ).toThrow();
  });
});
