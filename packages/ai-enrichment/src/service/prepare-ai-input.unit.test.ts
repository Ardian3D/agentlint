import { describe, expect, it } from "vitest";
import type { ReportJsonSnapshot } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";
import { createMockProvider } from "../provider/mock-provider.js";
import { enrichInMemory } from "../testing/enrich-in-memory.js";
import { prepareAiProviderInput } from "./prepare-ai-input.js";

function withLimitations(report: ReportJsonSnapshot, limitations: string[]): ReportJsonSnapshot {
  return { ...report, limitations };
}

describe("prepareAiProviderInput (shared production/fixture pipeline)", () => {
  it("builds messages and known keys for a healthy report", () => {
    const prepared = prepareAiProviderInput(PHASE4_FIXTURE_REPORTS.healthy_json);
    expect(prepared.messages[0]?.role).toBe("system");
    expect(prepared.messages[1]?.role).toBe("user");
    expect(prepared.input.schemaVersion).toBe("ai-input-v1");
    expect(prepared.knownFindingKeys.size).toBeGreaterThan(0);
  });

  it("rejects oversized sanitized input", () => {
    const report = withLimitations(
      PHASE4_FIXTURE_REPORTS.healthy_json,
      Array.from({ length: 12 }, () => "x".repeat(300)),
    );
    expect(() => prepareAiProviderInput(report, { maxInputBytes: 200 })).toThrow();
  });

  it("rejects secret-like limitation", () => {
    const report = withLimitations(PHASE4_FIXTURE_REPORTS.healthy_json, [
      "leak sk_live_abcdefghijklmnopqrstuvwxyz012345",
    ]);
    try {
      prepareAiProviderInput(report);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toMatch(/AI_SANITIZE|AI_PAYLOAD/);
    }
  });

  it("redacts credentialed URLs then fails secret assertion if residual patterns remain", () => {
    // scrub replaces credentialed URL with [redacted-url]; bare secrets still fail.
    const report = withLimitations(PHASE4_FIXTURE_REPORTS.healthy_json, [
      "see https://user:pass@evil.example.com/path",
    ]);
    // Credentialed URL is redacted during scrub — prepare should succeed after redaction.
    const prepared = prepareAiProviderInput(report);
    expect(JSON.stringify(prepared.input)).not.toMatch(/user:pass@/);
    expect(JSON.stringify(prepared.input)).toMatch(/redacted-url/);
  });

  it("strips control characters from limitations", () => {
    const report = withLimitations(PHASE4_FIXTURE_REPORTS.healthy_json, [
      "line\u0000with\u0007controls",
    ]);
    const prepared = prepareAiProviderInput(report);
    expect(prepared.input.limitations[0]).not.toMatch(/[\u0000\u0007]/);
  });
});

describe("enrichInMemory pre-send failures do not call provider", () => {
  it("oversized input", async () => {
    const provider = createMockProvider();
    const report = withLimitations(
      PHASE4_FIXTURE_REPORTS.healthy_json,
      Array.from({ length: 12 }, () => "y".repeat(300)),
    );
    const r = await enrichInMemory({
      report,
      provider,
      maxInputBytes: 200,
      retryDelayMs: 0,
    });
    expect(r.status).toBe("failed");
    expect(r.errorCode).toBe(AiErrorCode.AI_SANITIZE_REJECTED);
    expect(r.providerCalled).toBe(false);
    expect(provider.callCount).toBe(0);
  });

  it("secret-like limitation", async () => {
    const provider = createMockProvider();
    const report = withLimitations(PHASE4_FIXTURE_REPORTS.healthy_json, [
      "token=sk-abcdefghijklmnopqrstuvwxyz",
    ]);
    const r = await enrichInMemory({ report, provider, retryDelayMs: 0 });
    expect(r.status).toBe("failed");
    expect(r.providerCalled).toBe(false);
    expect(provider.callCount).toBe(0);
    expect(r.errorCode).toMatch(/AI_SANITIZE|AI_PAYLOAD/);
  });
});
