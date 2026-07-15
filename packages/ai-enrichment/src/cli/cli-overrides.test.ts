import { describe, expect, it } from "vitest";
import { loadAiEnrichmentConfig } from "../service/config.js";
import { applyCliOverrides, parseCliReenrichArgs } from "./cli-overrides.js";

describe("CLI reenrich overrides", () => {
  it("parses timeout, deadline, retries, and max output tokens", () => {
    const args = parseCliReenrichArgs([
      "--audit-id",
      "fdfe9bfb-038d-4899-a571-d51ad3abab9b",
      "--force",
      "--timeout-ms",
      "30000",
      "--total-deadline-ms",
      "40000",
      "--max-retries",
      "0",
      "--max-output-tokens",
      "900",
    ]);
    expect(args.force).toBe(true);
    expect(args.timeoutMs).toBe(30_000);
    expect(args.totalDeadlineMs).toBe(40_000);
    expect(args.maxRetries).toBe(0);
    expect(args.maxOutputTokens).toBe(900);
  });

  it("rejects invalid timeout", () => {
    expect(() => parseCliReenrichArgs(["--timeout-ms", "0"])).toThrow(/timeout-ms/);
    expect(() => parseCliReenrichArgs(["--timeout-ms", "999999"])).toThrow(/timeout-ms/);
  });

  it("applies overrides without mutating base defaults silently", () => {
    const base = loadAiEnrichmentConfig({});
    expect(base.timeoutMs).toBe(30_000);
    expect(base.maxRetries).toBe(1);
    const { config, appliedOverrides } = applyCliOverrides(base, {
      timeoutMs: 25_000,
      totalDeadlineMs: 35_000,
      maxRetries: 0,
      maxOutputTokens: 900,
    });
    expect(config.timeoutMs).toBe(25_000);
    expect(config.totalDeadlineMs).toBe(35_000);
    expect(config.maxRetries).toBe(0);
    expect(config.maxOutputTokens).toBe(900);
    expect(appliedOverrides).toEqual({
      timeoutMs: 25_000,
      totalDeadlineMs: 35_000,
      maxRetries: 0,
      maxOutputTokens: 900,
    });
    // Original defaults unchanged on base object fields not reassigned via spread
    expect(base.timeoutMs).toBe(30_000);
  });

  it("rejects total deadline below per-attempt timeout", () => {
    const base = loadAiEnrichmentConfig({});
    expect(() =>
      applyCliOverrides(base, {
        timeoutMs: 30_000,
        totalDeadlineMs: 10_000,
        maxRetries: null,
        maxOutputTokens: null,
      }),
    ).toThrow(/total deadline/);
  });
});
