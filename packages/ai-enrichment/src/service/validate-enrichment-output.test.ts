import { describe, expect, it } from "vitest";
import { aiValidatedOutputSchema } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { buildValidOutput } from "../provider/mock-provider.js";
import { buildSanitizedAiInput } from "../prompt/sanitize-input.js";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";
import { validateEnrichmentOutput } from "./validate-enrichment-output.js";

describe("validateEnrichmentOutput + strict schema", () => {
  const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.invalid_json);
  const keys = new Set(input.findings.map((f) => f.findingKey));
  const base = () => buildValidOutput(input);

  it("accepts strict valid mock output", () => {
    const out = base();
    const validated = validateEnrichmentOutput(JSON.stringify(out), keys);
    expect(validated.schemaVersion).toBe("ai-enrichment-v1");
    expect(validated.topPriorities.length).toBeGreaterThan(0);
  });

  it("rejects unknown top-level fields via strict schema", () => {
    const out = { ...base(), extraField: true };
    expect(() => validateEnrichmentOutput(JSON.stringify(out), keys)).toThrow();
    expect(aiValidatedOutputSchema.safeParse(out).success).toBe(false);
  });

  it("rejects score field", () => {
    const raw = JSON.stringify({ ...base(), overallScore: 100 });
    try {
      validateEnrichmentOutput(raw, keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_FORBIDDEN_FIELD);
    }
  });

  it("rejects grade field", () => {
    const raw = JSON.stringify({ ...base(), grade: "A" });
    try {
      validateEnrichmentOutput(raw, keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_FORBIDDEN_FIELD);
    }
  });

  it("rejects penalty/severity/confidence/evidence top-level fields", () => {
    for (const field of ["penalty", "severity", "confidence", "evidence"]) {
      const raw = JSON.stringify({ ...base(), [field]: "x" });
      try {
        validateEnrichmentOutput(raw, keys);
        expect.fail(`should reject ${field}`);
      } catch (e) {
        expect((e as { code: string }).code).toBe(AiErrorCode.AI_FORBIDDEN_FIELD);
      }
    }
  });

  it("rejects readinessVerdict / endpointOutcome / scoreLabel from AI", () => {
    for (const field of [
      "readinessVerdict",
      "endpointOutcome",
      "scoreLabel",
      "outcomeReasonCode",
      "initialHttpStatus",
      "finalHttpStatus",
    ]) {
      const raw = JSON.stringify({ ...base(), [field]: "not_ready" });
      try {
        validateEnrichmentOutput(raw, keys);
        expect.fail(`should reject ${field}`);
      } catch (e) {
        expect((e as { code: string }).code).toBe(AiErrorCode.AI_FORBIDDEN_FIELD);
      }
    }
  });

  it("rejects more than 5 priorities / strengths / plan steps", () => {
    const out = base();
    out.topPriorities = Array.from({ length: 6 }, (_, i) => ({
      findingKey: input.findings[0]!.findingKey,
      rationale: `r${i}`,
      suggestedAction: `a${i}`,
    }));
    expect(() => validateEnrichmentOutput(JSON.stringify(out), keys)).toThrow();

    const out2 = base();
    out2.strengths = ["a", "b", "c", "d", "e", "f"];
    expect(() => validateEnrichmentOutput(JSON.stringify(out2), keys)).toThrow();

    const out3 = base();
    out3.implementationPlan = Array.from({ length: 6 }, (_, i) => ({
      order: i + 1,
      findingKeys: [input.findings[0]!.findingKey],
      action: `a${i}`,
      expectedBenefit: `b${i}`,
    }));
    expect(() => validateEnrichmentOutput(JSON.stringify(out3), keys)).toThrow();
  });

  it("rejects oversized strings at schema layer", () => {
    const out = base();
    out.executiveSummary = "x".repeat(1201);
    expect(aiValidatedOutputSchema.safeParse(out).success).toBe(false);
  });

  it("rejects empty content", () => {
    try {
      validateEnrichmentOutput("", keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_MISSING);
    }
  });

  it("accepts single Markdown JSON fence", () => {
    const out = base();
    const fenced = "```json\n" + JSON.stringify(out) + "\n```";
    const validated = validateEnrichmentOutput(fenced, keys);
    expect(validated.schemaVersion).toBe("ai-enrichment-v1");
  });

  it("rejects prose-only content", () => {
    try {
      validateEnrichmentOutput("Sorry, I cannot help with that.", keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_JSON_INVALID);
    }
  });

  it("rejects multiple JSON objects", () => {
    const a = JSON.stringify(base());
    try {
      validateEnrichmentOutput(`${a}\n${a}`, keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_JSON_INVALID);
    }
  });

  it("classifies truncated JSON", () => {
    try {
      validateEnrichmentOutput('{"schemaVersion":"ai-enrichment-v1","executiveSummary":"', keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_TRUNCATED);
    }
  });

  it("rejects hallucinated findingKey", () => {
    const out = base();
    out.topPriorities = [
      {
        findingKey: "not.a.real.key:x",
        rationale: "fake",
        suggestedAction: "fake",
      },
    ];
    try {
      validateEnrichmentOutput(JSON.stringify(out), keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_UNKNOWN_FINDING_KEY);
    }
  });

  it("rejects non-contiguous implementation plan order", () => {
    const out = base();
    out.implementationPlan = [
      {
        order: 2,
        findingKeys: [input.findings[0]!.findingKey],
        action: "x",
        expectedBenefit: "y",
      },
    ];
    expect(() => validateEnrichmentOutput(JSON.stringify(out), keys)).toThrow();
  });

  it("rejects duplicate plan order", () => {
    const key = input.findings[0]!.findingKey;
    const out = base();
    out.implementationPlan = [
      { order: 1, findingKeys: [key], action: "a", expectedBenefit: "b" },
      { order: 1, findingKeys: [key], action: "c", expectedBenefit: "d" },
    ];
    try {
      validateEnrichmentOutput(JSON.stringify(out), keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_SCHEMA_INVALID);
    }
  });

  it("allows duplicate findingKeys across priorities (policy: known keys only)", () => {
    const key = input.findings[0]!.findingKey;
    const out = base();
    out.topPriorities = [
      { findingKey: key, rationale: "one", suggestedAction: "a" },
      { findingKey: key, rationale: "two", suggestedAction: "b" },
    ];
    const validated = validateEnrichmentOutput(JSON.stringify(out), keys);
    expect(validated.topPriorities).toHaveLength(2);
  });
});
