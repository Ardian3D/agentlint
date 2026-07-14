import { describe, expect, it } from "vitest";
import {
  authenticateOperator,
  extractBearerToken,
  isOperatorTokenConfigured,
  OPERATOR_TOKEN_MIN_ENCODED_LENGTH,
  sanitizeOperatorLabel,
  redactAuthHeaders,
} from "./operator-auth.js";

/** 32 bytes as hex (64 chars) — accepted strong format */
const STRONG = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

describe("operator-auth", () => {
  it("rejects short, repeated, sequential, and placeholder tokens", () => {
    expect(isOperatorTokenConfigured(undefined)).toBe(false);
    expect(isOperatorTokenConfigured("short")).toBe(false);
    expect(isOperatorTokenConfigured("a".repeat(32))).toBe(false);
    expect(isOperatorTokenConfigured("a".repeat(OPERATOR_TOKEN_MIN_ENCODED_LENGTH))).toBe(false);
    expect(isOperatorTokenConfigured("change-me")).toBe(false);
    expect(isOperatorTokenConfigured("x".repeat(64))).toBe(false);
    expect(isOperatorTokenConfigured(STRONG)).toBe(true);
  });

  it("accepts base64url-like secrets of sufficient length", () => {
    // 43+ mixed base64url
    const b64 = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_xyZAB";
    expect(b64.length).toBeGreaterThanOrEqual(43);
    expect(isOperatorTokenConfigured(b64)).toBe(true);
  });

  it("authenticates valid bearer with constant-time path", () => {
    const r = authenticateOperator({ token: STRONG, operatorLabel: "ops" }, `Bearer ${STRONG}`);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.operatorLabel).toBe("ops");
  });

  it("rejects wrong token", () => {
    const r = authenticateOperator(
      { token: STRONG, operatorLabel: "ops" },
      `Bearer ${"b".repeat(64)}`,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("invalid");
  });

  it("returns disabled when token not configured", () => {
    const r = authenticateOperator({ token: undefined, operatorLabel: "ops" }, `Bearer ${STRONG}`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("disabled");
  });

  it("rejects missing Authorization", () => {
    const r = authenticateOperator({ token: STRONG, operatorLabel: "ops" }, undefined);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("missing");
  });

  it("rejects malformed Authorization headers", () => {
    expect(extractBearerToken("Basic abc").ok).toBe(false);
    expect(extractBearerToken("Bearer").ok).toBe(false);
    expect(extractBearerToken("bearer token with spaces extra").ok).toBe(false);
  });

  it("rejects duplicate Authorization header values", () => {
    const r = extractBearerToken([`Bearer ${STRONG}`, `Bearer ${STRONG}`]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("invalid");
  });

  it("sanitizes operator labels", () => {
    expect(sanitizeOperatorLabel("ops\nadmin\r\x00")).toBe("opsadmin");
    expect(sanitizeOperatorLabel("  a  b  ")).toBe("a b");
  });

  it("redacts authorization headers", () => {
    const out = redactAuthHeaders({ Authorization: "Bearer secret", "x-other": "1" });
    expect(out.Authorization).toBe("[redacted]");
    expect(out["x-other"]).toBe("1");
  });
});
