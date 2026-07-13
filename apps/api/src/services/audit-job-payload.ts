/**
 * Production audit queue job payload schema.
 * Safe identifiers only — never request URL, query, body, credentials, or free-text user input.
 */

import { z } from "zod";

/** Forbidden field names that must never appear on a production job payload. */
export const FORBIDDEN_AUDIT_JOB_FIELDS = [
  "requestUrl",
  "displayUrl",
  "hostname",
  "targetUrl",
  "url",
  "query",
  "search",
  "fragment",
  "hash",
  "body",
  "requestBody",
  "serviceName",
  "serviceDescription",
  "credentials",
  "password",
  "username",
  "apiKey",
  "token",
  "authorization",
  "fixtureName",
  "sampleExecutor",
  "allowPrivateTargets",
  "privateTarget",
  "aiOutput",
  "reportJson",
] as const;

export const auditJobPayloadSchema = z
  .object({
    schemaVersion: z.literal("audit-job-v2"),
    auditId: z.string().uuid(),
    /** Attempt count starting at 0. Bounded by worker maxAttempts. */
    attempt: z.number().int().nonnegative().max(20),
    enqueuedAt: z.string().datetime(),
    /** Optional correlation id (opaque); never a URL. */
    requestId: z.string().min(1).max(128).optional(),
  })
  .strict();

export type AuditJobPayload = z.infer<typeof auditJobPayloadSchema>;

export type ClaimedAuditJob = AuditJobPayload & {
  claimToken: string;
  claimedAt: string;
  leaseExpiresAt: string;
};

export function parseAuditJobPayload(raw: unknown): AuditJobPayload {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const key of FORBIDDEN_AUDIT_JOB_FIELDS) {
      if (key in (raw as object)) {
        throw new Error("AUDIT_JOB_FORBIDDEN_FIELD");
      }
    }
  }
  return auditJobPayloadSchema.parse(raw);
}

export function serializeAuditJobPayload(job: AuditJobPayload): string {
  const parsed = auditJobPayloadSchema.parse(job);
  return JSON.stringify(parsed);
}

/** Assert serialized Redis job contains no secret-bearing or URL material. */
export function assertSafeSerializedJob(serialized: string): void {
  const lower = serialized.toLowerCase();
  if (lower.includes("http://") || lower.includes("https://")) {
    throw new Error("AUDIT_JOB_UNSAFE_SERIALIZATION");
  }
  if (serialized.includes("?") && /[?&][^=\s]+=/.test(serialized)) {
    throw new Error("AUDIT_JOB_UNSAFE_SERIALIZATION");
  }
  for (const needle of [
    "password",
    "api_key",
    "apikey",
    "authorization",
    "serviceDescription",
    "serviceName",
    "requestUrl",
    "displayUrl",
    "targetUrl",
  ]) {
    if (serialized.includes(needle)) {
      throw new Error("AUDIT_JOB_UNSAFE_SERIALIZATION");
    }
  }
}
