import { describe, expect, it } from "vitest";
import {
  authenticateOperator,
  isOperatorTokenConfigured,
  OPERATOR_TOKEN_MIN_BYTES,
} from "./operator-auth.js";

const STRONG = "a".repeat(32);

describe("operator-auth", () => {
  it("rejects short or missing tokens as not configured", () => {
    expect(isOperatorTokenConfigured(undefined)).toBe(false);
    expect(isOperatorTokenConfigured("short")).toBe(false);
    expect(isOperatorTokenConfigured("x".repeat(OPERATOR_TOKEN_MIN_BYTES - 1))).toBe(false);
    expect(isOperatorTokenConfigured(STRONG)).toBe(true);
  });

  it("authenticates valid bearer with constant-time path", () => {
    const r = authenticateOperator({ token: STRONG, operatorLabel: "ops" }, `Bearer ${STRONG}`);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.operatorLabel).toBe("ops");
  });

  it("rejects wrong token", () => {
    const r = authenticateOperator(
      { token: STRONG, operatorLabel: "ops" },
      `Bearer ${"b".repeat(32)}`,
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
});
