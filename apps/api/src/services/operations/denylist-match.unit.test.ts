import { describe, expect, it } from "vitest";
import {
  hostnameMatchesSuffix,
  matchDenylist,
  normalizeHostnameForDenylist,
  normalizeOriginForDenylist,
} from "./denylist-match.js";
import type { TargetDenylistRecord } from "@agentlint/database";

function rule(
  partial: Partial<TargetDenylistRecord> &
    Pick<TargetDenylistRecord, "ruleType" | "normalizedValue">,
): TargetDenylistRecord {
  return {
    id: partial.id ?? "00000000-0000-0000-0000-000000000001",
    ruleType: partial.ruleType,
    normalizedValue: partial.normalizedValue,
    reasonCode: partial.reasonCode ?? "OPERATOR_BLOCK",
    enabled: partial.enabled ?? true,
    createdAt: partial.createdAt ?? new Date().toISOString(),
    expiresAt: partial.expiresAt ?? null,
    createdBy: partial.createdBy ?? "operator",
  };
}

describe("denylist-match", () => {
  it("normalizes hostnames to lowercase without trailing dot", () => {
    expect(normalizeHostnameForDenylist("Example.COM.")).toBe("example.com");
  });

  it("matches exact hostname only", () => {
    const rules = [rule({ ruleType: "exact_hostname", normalizedValue: "evil.example" })];
    expect(matchDenylist("evil.example", rules).blocked).toBe(true);
    expect(matchDenylist("sub.evil.example", rules).blocked).toBe(false);
  });

  it("hostname_suffix matches host and subdomains, not suffix-of-label", () => {
    expect(hostnameMatchesSuffix("a.example.com", "example.com")).toBe(true);
    expect(hostnameMatchesSuffix("example.com", "example.com")).toBe(true);
    expect(hostnameMatchesSuffix("notexample.com", "example.com")).toBe(false);
    const rules = [rule({ ruleType: "hostname_suffix", normalizedValue: "blocked.test" })];
    expect(matchDenylist("foo.blocked.test", rules).blocked).toBe(true);
    expect(matchDenylist("blocked.test", rules).blocked).toBe(true);
    expect(matchDenylist("xblocked.test", rules).blocked).toBe(false);
  });

  it("matches exact origin when provided", () => {
    const rules = [rule({ ruleType: "exact_origin", normalizedValue: "https://pay.example.com" })];
    expect(matchDenylist("pay.example.com", rules, "https://pay.example.com").blocked).toBe(true);
    expect(matchDenylist("pay.example.com", rules, "http://pay.example.com").blocked).toBe(false);
  });

  it("ignores disabled and expired rules", () => {
    const rules = [
      rule({
        ruleType: "exact_hostname",
        normalizedValue: "gone.example",
        enabled: false,
      }),
      rule({
        ruleType: "exact_hostname",
        normalizedValue: "old.example",
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    ];
    expect(matchDenylist("gone.example", rules).blocked).toBe(false);
    expect(matchDenylist("old.example", rules).blocked).toBe(false);
  });

  it("normalizeOrigin strips default ports", () => {
    expect(normalizeOriginForDenylist("https://a.example:443")).toBe("https://a.example");
    expect(normalizeOriginForDenylist("http://a.example:80")).toBe("http://a.example");
  });
});
