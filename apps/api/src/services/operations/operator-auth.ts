/**
 * Operator authentication for protected internal routes (Phase 8).
 * Constant-time compare; never log tokens; disabled when token missing/weak.
 */

import { createHash, timingSafeEqual } from "node:crypto";

export const OPERATOR_TOKEN_MIN_BYTES = 32;

export type OperatorAuthConfig = {
  /** Raw token from environment. Empty/undefined disables operator surface. */
  token: string | undefined;
  /** Safe operator identity label stored in audit events (not the token). */
  operatorLabel: string;
};

export type OperatorAuthResult =
  { ok: true; operatorLabel: string } | { ok: false; reason: "disabled" | "missing" | "invalid" };

/**
 * Validate operator token strength. Production requires ≥32 bytes of entropy
 * (we enforce minimum string length 32; recommend 32 random bytes base64url).
 */
export function isOperatorTokenConfigured(token: string | undefined | null): boolean {
  if (!token || typeof token !== "string") return false;
  const t = token.trim();
  if (t.length < OPERATOR_TOKEN_MIN_BYTES) return false;
  // Reject obvious placeholders
  if (/^(change-me|replace-me|todo|xxx|test)$/i.test(t)) return false;
  return true;
}

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

/**
 * Constant-time comparison of presented bearer token against configured token.
 * Does not leak which failure mode beyond disabled vs invalid for auth callers
 * that choose to map both to 404 (anti-enumeration).
 */
export function authenticateOperator(
  config: OperatorAuthConfig,
  authorizationHeader: string | undefined,
): OperatorAuthResult {
  if (!isOperatorTokenConfigured(config.token)) {
    return { ok: false, reason: "disabled" };
  }

  if (!authorizationHeader || typeof authorizationHeader !== "string") {
    return { ok: false, reason: "missing" };
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  if (!match?.[1]) {
    return { ok: false, reason: "missing" };
  }

  const presented = match[1];
  const expected = config.token!.trim();

  try {
    const a = hashToken(presented);
    const b = hashToken(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, reason: "invalid" };
    }
  } catch {
    return { ok: false, reason: "invalid" };
  }

  return {
    ok: true,
    operatorLabel: (config.operatorLabel || "operator").slice(0, 128),
  };
}

/** Strip Authorization from loggable header objects. */
export function redactAuthHeaders(
  headers: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!headers) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (/^authorization$/i.test(k) || /^x-operator-token$/i.test(k)) {
      out[k] = "[redacted]";
    } else {
      out[k] = v;
    }
  }
  return out;
}
