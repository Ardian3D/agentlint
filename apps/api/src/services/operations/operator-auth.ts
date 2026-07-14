/**
 * Operator authentication for protected internal routes (Phase 8).
 * Constant-time compare; never log tokens; disabled when token missing/weak.
 *
 * Secure token format (production):
 * - Prefer 32 random bytes as base64url (≥43 chars), OR
 * - 64 hex characters (32 bytes).
 * Generate (do not print in shared logs): openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
 */

import { createHash, timingSafeEqual } from "node:crypto";

/** Minimum raw entropy bytes required (encoded form is longer). */
export const OPERATOR_TOKEN_MIN_BYTES = 32;

/** Minimum accepted encoded string length for base64url/hex material. */
export const OPERATOR_TOKEN_MIN_ENCODED_LENGTH = 43;

export type OperatorAuthConfig = {
  /** Raw token from environment. Empty/undefined disables operator surface. */
  token: string | undefined;
  /** Safe operator identity label stored in audit events (not the token). */
  operatorLabel: string;
};

export type OperatorAuthResult =
  { ok: true; operatorLabel: string } | { ok: false; reason: "disabled" | "missing" | "invalid" };

const PLACEHOLDER_RE =
  /^(change-me|replace-me|todo|xxx|test|password|secret|operator|admin|agentlint)([._-]?)*$/i;

function isAllSameChar(s: string): boolean {
  if (s.length === 0) return true;
  const c = s[0];
  for (let i = 1; i < s.length; i++) {
    if (s[i] !== c) return false;
  }
  return true;
}

function isWeakSequential(s: string): boolean {
  const lower = s.toLowerCase();
  if (/^(0123456789|abcdef|abcdefghijklmnopqrstuvwxyz)+$/i.test(lower)) return true;
  if (/^(0{8,}|1{8,}|a{8,}|f{8,})/i.test(lower)) return true;
  return false;
}

/**
 * Validate operator token strength.
 * Accepts:
 * - ≥64 hex chars (32+ bytes), or
 * - ≥43 chars base64url-like material with sufficient length (MVP proxy for 32 random bytes).
 * Rejects short, repeated, sequential, and placeholder tokens.
 */
export function isOperatorTokenConfigured(token: string | undefined | null): boolean {
  if (!token || typeof token !== "string") return false;
  const t = token.trim();
  if (t.length < OPERATOR_TOKEN_MIN_ENCODED_LENGTH) return false;
  if (PLACEHOLDER_RE.test(t)) return false;
  if (isAllSameChar(t)) return false;
  if (isWeakSequential(t)) return false;

  // 64+ hex characters ≈ 32 bytes
  if (/^[0-9a-fA-F]{64,}$/.test(t)) return true;

  // base64url alphabet (optionally padded) — length ≥ 43 for 32 bytes
  if (/^[A-Za-z0-9_-]{43,}={0,2}$/.test(t)) return true;

  // Allow longer mixed secrets only if high enough length and mixed charset
  if (t.length >= 64 && /[A-Za-z]/.test(t) && /[0-9]/.test(t)) return true;

  return false;
}

/** Sanitize operator label for logs/events (no control chars / newlines). */
export function sanitizeOperatorLabel(label: string | undefined | null): string {
  const raw = (label || "operator").toString();
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 128);
  return cleaned || "operator";
}

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

/**
 * Extract a single Bearer token from Authorization header value(s).
 * Duplicate / multi-value headers are rejected (invalid).
 * Query parameters must never carry credentials (caller must not pass query).
 */
export function extractBearerToken(
  authorizationHeader: string | string[] | undefined,
): { ok: true; token: string } | { ok: false; reason: "missing" | "invalid" } {
  if (authorizationHeader == null) {
    return { ok: false, reason: "missing" };
  }
  if (Array.isArray(authorizationHeader)) {
    if (authorizationHeader.length !== 1) {
      return { ok: false, reason: "invalid" };
    }
    return extractBearerToken(authorizationHeader[0]);
  }
  if (typeof authorizationHeader !== "string") {
    return { ok: false, reason: "invalid" };
  }
  const trimmed = authorizationHeader.trim();
  if (!trimmed) return { ok: false, reason: "missing" };
  // Reject multiple scheme segments / commas
  if (trimmed.includes(",") || (trimmed.match(/\bBearer\b/gi) ?? []).length > 1) {
    return { ok: false, reason: "invalid" };
  }
  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  if (!match?.[1]) {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, token: match[1] };
}

/**
 * Constant-time comparison of presented bearer token against configured token.
 * Does not leak which failure mode beyond disabled vs invalid for auth callers
 * that choose to map both to 404 (anti-enumeration).
 */
export function authenticateOperator(
  config: OperatorAuthConfig,
  authorizationHeader: string | string[] | undefined,
): OperatorAuthResult {
  if (!isOperatorTokenConfigured(config.token)) {
    return { ok: false, reason: "disabled" };
  }

  const extracted = extractBearerToken(authorizationHeader);
  if (!extracted.ok) {
    return { ok: false, reason: extracted.reason };
  }

  const presented = extracted.token;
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
    operatorLabel: sanitizeOperatorLabel(config.operatorLabel),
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
