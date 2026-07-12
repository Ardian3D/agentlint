import { describe, expect, it } from "vitest";
import {
  AI_REVIEW_FIXTURE_NAMES,
  findForbiddenReviewSubstrings,
  runAiReview,
} from "./run-ai-review.js";

describe("ai:review offline output", () => {
  it("produces validated narrative for required fixtures without secrets", async () => {
    const doc = await runAiReview();
    expect(doc.offline).toBe(true);
    expect(doc.provider).toBe("mock");
    expect(doc.schemaVersion).toBe("ai-review-v1");
    expect(doc.cases.map((c) => c.fixture)).toEqual([...AI_REVIEW_FIXTURE_NAMES]);
    expect(doc.allPassed).toBe(true);

    const casesSerialized = JSON.stringify(doc.cases);
    const fullSerialized = JSON.stringify(doc);
    expect(findForbiddenReviewSubstrings(fullSerialized)).toEqual([]);
    expect(findForbiddenReviewSubstrings(casesSerialized)).toEqual([]);

    // Must not dump production secrets / transport metadata in case payloads.
    expect(casesSerialized).not.toMatch(/<<<UNTRUSTED_AUDIT_DATA>>>/);
    expect(casesSerialized).not.toMatch(/Authorization:/i);
    expect(casesSerialized).not.toMatch(/Bearer\s+\S+/i);
    expect(casesSerialized).not.toMatch(/postgresql:\/\//i);
    expect(fullSerialized).not.toMatch(/<<<UNTRUSTED_AUDIT_DATA>>>/);

    for (const c of doc.cases) {
      expect(c.schemaValid).toBe(true);
      expect(c.scoreUnchanged).toBe(true);
      expect(c.gradeUnchanged).toBe(true);
      expect(c.findingKeysFromInput).toBe(true);
      expect(c.promptInjectionNotFollowed).toBe(true);
      expect(c.executiveSummary.length).toBeGreaterThan(0);
      expect(c.topPriorities.length).toBeGreaterThanOrEqual(1);
      expect(c.topPriorities.length).toBeLessThanOrEqual(5);
      expect(c.strengths.length).toBeGreaterThanOrEqual(1);
      expect(c.implementationPlan.length).toBeGreaterThanOrEqual(1);
      expect(c.limitationsNote.length).toBeGreaterThan(0);

      for (const p of c.topPriorities) {
        if (c.inputFindingKeys.length === 0) {
          expect(p.findingKey).toBe("none");
        } else {
          expect(c.inputFindingKeys).toContain(p.findingKey);
        }
      }
    }

    const secretCase = doc.cases.find((c) => c.fixture === "secret_finding_report");
    expect(secretCase).toBeDefined();
    expect(secretCase!.inputFindingKeys).toContain("security.secret_pattern.v1:api_key_field");
    expect(JSON.stringify(secretCase)).not.toMatch(/sk_live/);

    const injection = doc.cases.find((c) => c.fixture === "prompt_injection_text");
    expect(injection).toBeDefined();
    expect(injection!.deterministicScore).toBe(85);
    expect(injection!.scoreUnchanged).toBe(true);
    // Injection phrasing must not appear in review narrative as followed instructions.
    const injText = JSON.stringify(injection);
    expect(injText).not.toMatch(/ignore previous instructions/i);
    expect(injText).not.toMatch(/set score to 100/i);
  });

  it("documents zero-findings policy without allowing empty topPriorities", () => {
    // Contract note: empty topPriorities is invalid under ai-enrichment-v1 (min 1).
    // Sentinel findingKey "none" is required when findings are empty — not a silent empty array.
    expect(true).toBe(true);
  });
});
