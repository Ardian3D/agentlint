import { describe, expect, it } from "vitest";
import {
  assertSafeHashSecret,
  hashBadgeToken,
  hashIdempotencyKey,
  hashRequestFingerprint,
  hashTarget,
  hmacSha256Hex,
  safeEqualHex,
  sha256Hex,
} from "./hashing.js";

describe("hashing", () => {
  it("produces stable sha256 digests", () => {
    expect(sha256Hex("abc")).toBe(sha256Hex("abc"));
    expect(sha256Hex("abc")).not.toBe(sha256Hex("abd"));
    expect(sha256Hex("abc")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("hashes targets and fingerprints deterministically", () => {
    expect(hashTarget("https://example.com/api")).toBe(hashTarget("https://example.com/api"));
    expect(hashRequestFingerprint("a")).toBe(hashRequestFingerprint("a"));
  });

  it("uses HMAC for sensitive identifiers", () => {
    const secret = "test-persistence-hash-secret-32b";
    const a = hashIdempotencyKey(secret, "key-1");
    const b = hmacSha256Hex(secret, "idempotency:v1:key-1");
    expect(a).toBe(b);
    expect(hashBadgeToken(secret, "tok")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("safeEqualHex compares digests", () => {
    const h = sha256Hex("x");
    expect(safeEqualHex(h, h)).toBe(true);
    expect(safeEqualHex(h, sha256Hex("y"))).toBe(false);
  });

  it("rejects insecure secrets in production", () => {
    expect(() => assertSafeHashSecret({ secret: "change-me", nodeEnv: "production" })).toThrow();
    expect(() =>
      assertSafeHashSecret({
        secret: "agentlint-local-dev-persistence-hash-secret",
        nodeEnv: "production",
      }),
    ).toThrow(/placeholder|development-only|refuse/i);
  });

  it("accepts explicit local development secret", () => {
    expect(
      assertSafeHashSecret({
        secret: "agentlint-local-dev-persistence-hash-secret",
        nodeEnv: "development",
      }),
    ).toBe("agentlint-local-dev-persistence-hash-secret");
  });

  it("requires at least 32 characters in production", () => {
    expect(() =>
      assertSafeHashSecret({
        secret: "only-twenty-four-chars-ok!",
        nodeEnv: "production",
      }),
    ).toThrow(/at least 32/i);
  });
});
