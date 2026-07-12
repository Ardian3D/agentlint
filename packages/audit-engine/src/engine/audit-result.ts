import { z } from "zod";
import {
  auditSourceSchema,
  auditStatusSchema,
  findingDomainSchema,
  gradeSchema,
  scoreBreakdownSchema,
  auditModeSchema,
} from "@agentlint/shared";

/**
 * Production audit request — no fixtureName, no transport hooks.
 */
export const deterministicAuditRequestSchema = z
  .object({
    targetUrl: z.string().min(1).max(2048),
    source: auditSourceSchema,
    mode: z.literal("passive_public"),
    idempotencyKey: z.string().min(1).max(256).optional(),
    requestId: z.string().min(1).max(128).optional(),
    serviceName: z.string().max(200).optional(),
    serviceDescription: z.string().max(4000).optional(),
    expectedStatusCode: z.number().int().min(100).max(599).optional(),
    expectedContentType: z.string().max(200).optional(),
  })
  .strict();
export type DeterministicAuditRequest = z.infer<typeof deterministicAuditRequestSchema>;

/** Reject unknown keys like fixtureName at the boundary. */
export function parseProductionAuditRequest(input: unknown): DeterministicAuditRequest {
  if (input && typeof input === "object" && "fixtureName" in input) {
    throw new Error("fixtureName is not allowed on production DeterministicAuditRequest");
  }
  return deterministicAuditRequestSchema.parse(input);
}

export const auditRunMetadataSchema = z.object({
  sampleIndex: z.number().int().nonnegative(),
  statusCode: z.number().int().min(100).max(599).nullable(),
  contentType: z.string().max(200).nullable(),
  responseBytes: z.number().int().nonnegative().nullable(),
  dnsMs: z.number().nonnegative().nullable(),
  totalMs: z.number().nonnegative().nullable(),
  errorCode: z.string().max(128).nullable(),
  responseShape: z
    .object({
      rootType: z.enum(["object", "array", "string", "number", "boolean", "null", "unknown"]),
      topLevelKeys: z.array(z.string().max(200)).max(100).optional(),
      isJson: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});
export type AuditRunMetadata = z.infer<typeof auditRunMetadataSchema>;

export const deterministicAuditResultSchema = z.object({
  auditId: z.string().uuid(),
  /** Opaque public handle for status/report share links (not the audit UUID). */
  publicHandle: z.string().min(16).max(128),
  target: z.object({
    /** Privacy-safe display URL (no sensitive query). */
    normalizedUrl: z.string().min(1).max(2048),
    hostname: z.string().min(1).max(255),
  }),
  /** Includes pending/running for concurrent idempotency in-progress responses. */
  status: auditStatusSchema,
  overallScore: z.number().int().min(0).max(100).nullable(),
  grade: gradeSchema.nullable(),
  scoreVersion: z.string().min(1).max(64),
  engineVersion: z.string().min(1).max(64),
  scoreBreakdown: scoreBreakdownSchema.nullable(),
  findings: z.array(findingDomainSchema).max(200),
  limitations: z.array(z.string().min(1).max(500)).max(50),
  runs: z.array(auditRunMetadataSchema).max(10),
  startedAt: z.string().datetime(),
  /** Null while audit is still pending/running. */
  completedAt: z.string().datetime().nullable(),
  mode: auditModeSchema,
  source: auditSourceSchema,
  errorCode: z.string().max(128).nullable().optional(),
  /** True when another worker holds the idempotent audit in progress. */
  inProgress: z.boolean().optional(),
});
export type DeterministicAuditResult = z.infer<typeof deterministicAuditResultSchema>;

/** Result of creating a pending audit without executing network samples. */
export const preparedAuditSchema = z.object({
  auditId: z.string().uuid(),
  publicHandle: z.string().min(16).max(128),
  created: z.boolean(),
  status: auditStatusSchema,
  /** Full request URL kept only in memory / short-lived job payload — not for logs. */
  requestUrl: z.string().min(1).max(2048),
  displayUrl: z.string().min(1).max(2048),
  hostname: z.string().min(1).max(255),
  source: auditSourceSchema,
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  inProgress: z.boolean(),
});
export type PreparedAudit = z.infer<typeof preparedAuditSchema>;
