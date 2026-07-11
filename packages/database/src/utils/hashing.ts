import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { assertPersistenceHashSecret, type NodeEnvName } from "@agentlint/config";

export type HashSecretConfig = {
  secret: string;
  /** @deprecated Prefer nodeEnv + assertPersistenceHashSecret rules. Kept for call-site clarity. */
  allowInsecureDevSecret?: boolean;
  nodeEnv?: string;
};

/**
 * Validate PERSISTENCE_HASH_SECRET.
 * Production requires ≥32 chars and rejects placeholders / development-only values.
 * Never generates a random secret per process (must be stable across restarts).
 */
export function assertSafeHashSecret(config: HashSecretConfig): string {
  const nodeEnv = (config.nodeEnv ?? process.env.NODE_ENV ?? "development") as NodeEnvName;
  const env: NodeEnvName =
    nodeEnv === "production" || nodeEnv === "test" || nodeEnv === "development"
      ? nodeEnv
      : "development";

  return assertPersistenceHashSecret(config.secret, env).secret;
}

/** Deterministic SHA-256 hex digest for deduplication of normalized content. */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** HMAC-SHA256 hex for sensitive or guessable identifiers. Never log raw input. */
export function hmacSha256Hex(secret: string, input: string): string {
  return createHmac("sha256", secret).update(input, "utf8").digest("hex");
}

/**
 * Target hash from normalized URL (no credentials). SHA-256 is appropriate
 * because the input is already a controlled, normalized form used for dedupe.
 */
export function hashTarget(normalizedUrl: string): string {
  return sha256Hex(`target:v1:${normalizedUrl}`);
}

/**
 * Request fingerprint for idempotency comparison.
 * Callers must pass a stable canonical serialization of the request shape.
 */
export function hashRequestFingerprint(canonicalRequest: string): string {
  return sha256Hex(`fingerprint:v1:${canonicalRequest}`);
}

/** Hash raw idempotency key with server secret (raw key never persisted). */
export function hashIdempotencyKey(secret: string, rawKey: string): string {
  return hmacSha256Hex(secret, `idempotency:v1:${rawKey}`);
}

/** Hash payment reference / proof identifier (raw proof never persisted). */
export function hashPaymentReference(secret: string, rawReference: string): string {
  return hmacSha256Hex(secret, `payment_ref:v1:${rawReference}`);
}

/** Hash badge management token. */
export function hashBadgeToken(secret: string, rawToken: string): string {
  return hmacSha256Hex(secret, `badge:v1:${rawToken}`);
}

/** Hash ownership challenge token. */
export function hashOwnershipToken(secret: string, rawToken: string): string {
  return hmacSha256Hex(secret, `ownership:v1:${rawToken}`);
}

/** Constant-time compare of equal-length hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}
