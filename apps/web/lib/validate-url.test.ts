import { describe, expect, it } from "vitest";
import { validateTargetUrlClient } from "./validate-url";

describe("validateTargetUrlClient", () => {
  it("requires a URL", () => {
    expect(validateTargetUrlClient("").ok).toBe(false);
  });

  it("accepts https URLs with path only", () => {
    const r = validateTargetUrlClient("https://api.example.com/agent");
    expect(r.ok).toBe(true);
  });

  it("accepts https://example.com/path", () => {
    const r = validateTargetUrlClient("https://example.com/path");
    expect(r.ok).toBe(true);
  });

  it("rejects credentials", () => {
    const r = validateTargetUrlClient("https://user:pass@example.com/");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("CREDENTIALS");
  });

  it("rejects query strings (including non-secret)", () => {
    const secret = "secret-value-should-not-leak";
    const r = validateTargetUrlClient(`https://example.com/path?api_key=${secret}`);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("QUERY_NOT_ALLOWED");
      expect(r.message).not.toContain(secret);
    }
  });

  it("rejects any non-empty query for MVP consistency", () => {
    const r = validateTargetUrlClient("https://example.com/path?foo=bar");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("QUERY_NOT_ALLOWED");
  });

  it("rejects fragments", () => {
    const r = validateTargetUrlClient("https://example.com/path#section");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("FRAGMENT_NOT_ALLOWED");
  });

  it("rejects non-http schemes", () => {
    const r = validateTargetUrlClient("ftp://example.com/");
    expect(r.ok).toBe(false);
  });

  it("rejects overly long input", () => {
    const r = validateTargetUrlClient(`https://example.com/${"a".repeat(3000)}`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("TOO_LONG");
  });
});
