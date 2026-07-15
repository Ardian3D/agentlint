import { describe, expect, it } from "vitest";
import { AiErrorCode } from "../contracts/error-codes.js";
import { assertConfigReadyForLiveCall, loadAiEnrichmentConfig } from "./config.js";

describe("loadAiEnrichmentConfig", () => {
  it("disables AI by default", () => {
    const config = loadAiEnrichmentConfig({});
    expect(config.enabled).toBe(false);
    expect(config.model).toBe("deepseek-v4-flash");
    expect(config.maxRetries).toBe(1);
    expect(config.timeoutMs).toBe(30_000);
    expect(config.totalDeadlineMs).toBe(40_000);
    expect(config.maxOutputTokens).toBe(1800);
  });

  it("parses enabled true with key", () => {
    const config = loadAiEnrichmentConfig({
      AI_ENRICHMENT_ENABLED: "true",
      DEEPSEEK_API_KEY: "test-key",
      DEEPSEEK_MODEL: "deepseek-v4-flash",
      AI_TIMEOUT_MS: "5000",
      AI_MAX_RETRIES: "1",
    });
    expect(config.enabled).toBe(true);
    expect(config.apiKey).toBe("test-key");
    expect(config.timeoutMs).toBe(5000);
  });

  it("assertConfigReadyForLiveCall fails when disabled", () => {
    const config = loadAiEnrichmentConfig({ AI_ENRICHMENT_ENABLED: "false" });
    try {
      assertConfigReadyForLiveCall(config);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_DISABLED);
    }
  });

  it("assertConfigReadyForLiveCall fails when key missing", () => {
    const config = loadAiEnrichmentConfig({
      AI_ENRICHMENT_ENABLED: "true",
      DEEPSEEK_API_KEY: "",
    });
    try {
      assertConfigReadyForLiveCall(config);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONFIG_MISSING_KEY);
    }
  });
});
