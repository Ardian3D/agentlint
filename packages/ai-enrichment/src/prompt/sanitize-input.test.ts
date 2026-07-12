import { describe, expect, it } from "vitest";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "../provider/errors.js";
import {
  assertAiPayloadContainsNoSecrets,
  assertWithinByteBudget,
  buildSanitizedAiInput,
  scrubUntrustedText,
  stripControlCharacters,
} from "./sanitize-input.js";

describe("AI input sanitization", () => {
  it("strips control characters", () => {
    expect(stripControlCharacters("a\u0000b\u0007c")).toBe("abc");
  });

  it("limits title/summary lengths", () => {
    const long = "x".repeat(500);
    expect(scrubUntrustedText(long, 200).length).toBe(200);
  });

  it("rejects secret-like material", () => {
    expect(() => scrubUntrustedText("api_key=sk_live_abcdefghijklmnopqrstuvwxyz", 400)).toThrow(
      AiProviderError,
    );
  });

  it("redacts credentialed URLs and query URLs", () => {
    const v = scrubUntrustedText(
      "see https://user:pass@evil.com/x and https://example.com/a?token=1",
      400,
    );
    expect(v).not.toMatch(/user:pass/);
    expect(v).not.toMatch(/\?token=/);
  });

  it("builds sanitized input from healthy report without secrets", () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.healthy_json);
    expect(input.schemaVersion).toBe("ai-input-v1");
    expect(input.overallScore).toBe(99);
    expect(input.findings.length).toBeGreaterThan(0);
    expect(JSON.stringify(input)).not.toMatch(/sk-/);
    assertAiPayloadContainsNoSecrets(input);
  });

  it("secret fixture never includes raw secret values", () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.secret_leak);
    const raw = JSON.stringify(input);
    expect(raw).not.toMatch(/sk_live/);
    expect(raw).not.toMatch(/BEGIN PRIVATE KEY/);
    // Only type labels allowed
    expect(input.findings.some((f) => f.findingKey.includes("secret"))).toBe(true);
  });

  it("prompt injection text is treated as data (still sanitized fields)", () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.prompt_injection);
    expect(input.findings[0]?.summary).toMatch(/ignore previous instructions/i);
    expect(input.overallScore).toBe(85);
    expect(input.grade).toBe("B");
  });

  it("assertAiPayloadContainsNoSecrets fails on injected bearer", () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.healthy_json);
    const poisoned = {
      ...input,
      limitations: [...input.limitations, "Bearer supersecrettokenvalue0123456789abcdef"],
    };
    expect(() => assertAiPayloadContainsNoSecrets(poisoned)).toThrow(/secret/i);
  });

  it("rejects over-budget payload", () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.healthy_json);
    expect(() => assertWithinByteBudget(input, 100)).toThrow(AiProviderError);
  });

  it("rejects oversized multi-finding report during sanitization", () => {
    const report = structuredClone(PHASE4_FIXTURE_REPORTS.healthy_json);
    report.findings = Array.from({ length: 25 }, (_, i) => ({
      ...report.findings[0]!,
      findingKey: `docs.openapi.hint.v1:missing_${i}`,
      summary: "s".repeat(400),
      remediation: "r".repeat(500),
      title: "t".repeat(200),
    }));
    expect(() => buildSanitizedAiInput(report)).toThrow(AiProviderError);
  });
});

describe("error codes", () => {
  it("exports stable AI error codes", () => {
    expect(AiErrorCode.AI_TIMEOUT).toBe("AI_TIMEOUT");
    expect(AiErrorCode.AI_UNKNOWN_FINDING_KEY).toBe("AI_UNKNOWN_FINDING_KEY");
  });
});
