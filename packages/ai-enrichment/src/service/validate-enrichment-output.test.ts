import { describe, expect, it } from "vitest";
import { AiErrorCode } from "../contracts/error-codes.js";
import { buildValidOutput } from "../provider/mock-provider.js";
import { buildSanitizedAiInput } from "../prompt/sanitize-input.js";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";
import { validateEnrichmentOutput } from "./validate-enrichment-output.js";

describe("validateEnrichmentOutput", () => {
  const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.invalid_json);
  const keys = new Set(input.findings.map((f) => f.findingKey));

  it("accepts strict valid mock output", () => {
    const out = buildValidOutput(input);
    const validated = validateEnrichmentOutput(JSON.stringify(out), keys);
    expect(validated.schemaVersion).toBe("ai-enrichment-v1");
    expect(validated.topPriorities.length).toBeGreaterThan(0);
  });

  it("rejects unknown fields via strict schema", () => {
    const out = { ...buildValidOutput(input), extraField: true };
    expect(() => validateEnrichmentOutput(JSON.stringify(out), keys)).toThrow();
  });

  it("rejects score field", () => {
    const raw = JSON.stringify({ ...buildValidOutput(input), overallScore: 100 });
    expect(() => validateEnrichmentOutput(raw, keys)).toThrow(/Forbidden|AI_FORBIDDEN/i);
  });

  it("rejects grade field", () => {
    const raw = JSON.stringify({ ...buildValidOutput(input), grade: "A" });
    try {
      validateEnrichmentOutput(raw, keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_FORBIDDEN_FIELD);
    }
  });

  it("rejects hallucinated findingKey", () => {
    const out = buildValidOutput(input);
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

  it("rejects more than 5 priorities at schema layer", () => {
    const out = buildValidOutput(input);
    out.topPriorities = Array.from({ length: 6 }, (_, i) => ({
      findingKey: input.findings[0]!.findingKey,
      rationale: `r${i}`,
      suggestedAction: `a${i}`,
    }));
    expect(() => validateEnrichmentOutput(JSON.stringify(out), keys)).toThrow();
  });

  it("rejects non-contiguous implementation plan order", () => {
    const out = buildValidOutput(input);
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

  it("rejects empty content", () => {
    try {
      validateEnrichmentOutput("", keys);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_EMPTY_OUTPUT);
    }
  });
});
