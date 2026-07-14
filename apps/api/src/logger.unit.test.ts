import { describe, expect, it } from "vitest";
import { assertNoSecretLeakage, LOGGER_REDACT_PATHS } from "./logger.js";

describe("logger redaction sentinels", () => {
  it("includes critical secret paths", () => {
    expect(LOGGER_REDACT_PATHS).toContain("req.headers.authorization");
    expect(LOGGER_REDACT_PATHS).toContain("OPERATOR_TOKEN");
    expect(LOGGER_REDACT_PATHS).toContain("DEEPSEEK_API_KEY");
  });

  it("assertNoSecretLeakage rejects bearer and db urls", () => {
    expect(() =>
      assertNoSecretLeakage(JSON.stringify({ h: "Bearer abcdefghijklmnopqrstuvwxyz" })),
    ).toThrow(/Secret leakage/);
    expect(() =>
      assertNoSecretLeakage("postgresql://agentlint:agentlint@localhost:5432/x"),
    ).toThrow(/Secret leakage/);
  });

  it("allows safe operational log payloads", () => {
    expect(() =>
      assertNoSecretLeakage(
        JSON.stringify({
          event: "control_changed",
          version: 2,
          operatorLabel: "ops",
          requestId: "req_1",
        }),
      ),
    ).not.toThrow();
  });
});
