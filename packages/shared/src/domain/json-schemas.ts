import { z } from "zod";
import {
  aiEnrichmentStatusSchema,
  auditModeSchema,
  auditSourceSchema,
  auditStatusSchema,
  confidenceSchema,
  findingCategorySchema,
  findingSourceSchema,
  gradeSchema,
  reportVisibilitySchema,
  severitySchema,
} from "./enums.js";

/** Bounded evidence item. Must set `redacted` explicitly. */
export const findingEvidenceItemSchema = z.object({
  label: z.string().min(1).max(200),
  value: z.string().max(2000),
  redacted: z.boolean(),
});
export type FindingEvidenceItem = z.infer<typeof findingEvidenceItemSchema>;

export const findingEvidenceSchema = z.array(findingEvidenceItemSchema).max(20);
export type FindingEvidence = z.infer<typeof findingEvidenceSchema>;

/**
 * Category subscores that sum toward the overall readiness score.
 * Values are 0–100 per category contribution after penalties (engine-defined).
 */
export const scoreBreakdownSchema = z.object({
  reliability: z.number().min(0).max(100),
  apiCorrectness: z.number().min(0).max(100),
  securityHygiene: z.number().min(0).max(100),
  agentUsability: z.number().min(0).max(100),
  marketplaceReadiness: z.number().min(0).max(100),
  capsApplied: z.array(z.string().max(200)).max(20).optional().default([]),
  scoreVersion: z.string().min(1).max(64),
});
export type ScoreBreakdown = z.output<typeof scoreBreakdownSchema>;

/**
 * Snapshot of caller-supplied audit input (no secrets, no embedded credentials).
 * Target URL should already be credential-stripped before persistence.
 */
export const auditInputSnapshotSchema = z.object({
  targetUrl: z.string().min(1).max(2048),
  serviceName: z.string().max(200).optional(),
  serviceDescription: z.string().max(4000).optional(),
  requestMethod: z.enum(["GET", "POST"]).default("GET"),
  /** Body size metadata only; never store huge payloads. */
  requestBodyPresent: z.boolean().optional().default(false),
  expectedStatusCode: z.number().int().min(100).max(599).optional(),
  expectedContentType: z.string().max(200).optional(),
  openApiUrl: z.string().max(2048).optional(),
  jsonSchemaPresent: z.boolean().optional().default(false),
  declaredPriceUsd: z.number().nonnegative().max(1_000_000).optional(),
  category: z.string().max(100).optional(),
  auditMode: auditModeSchema,
  source: auditSourceSchema,
  /** Internal marker for seed/dev fixtures — never used as public product copy. */
  fixtureKind: z.enum(["development_sample"]).optional(),
});
/** Parsed/persisted snapshot (defaults applied). */
export type AuditInputSnapshot = z.output<typeof auditInputSnapshotSchema>;
/** Caller input before defaults. */
export type AuditInputSnapshotInput = z.input<typeof auditInputSnapshotSchema>;

export const auditLimitationsSchema = z.array(z.string().min(1).max(500)).max(50);
export type AuditLimitations = z.infer<typeof auditLimitationsSchema>;

/**
 * Structural response metadata only — never a full response body.
 */
export const responseShapeSchema = z
  .object({
    rootType: z.enum(["object", "array", "string", "number", "boolean", "null", "unknown"]),
    topLevelKeys: z.array(z.string().max(200)).max(100).optional(),
    isJson: z.boolean().optional(),
    approximateDepth: z.number().int().nonnegative().max(64).optional(),
  })
  .strict();
export type ResponseShape = z.infer<typeof responseShapeSchema>;

/**
 * Redirect hop metadata. URLs must not contain credentials.
 */
export const redirectChainSchema = z
  .array(
    z.object({
      url: z.string().max(2048),
      statusCode: z.number().int().min(100).max(599).optional(),
    }),
  )
  .max(10);
export type RedirectChain = z.infer<typeof redirectChainSchema>;

/**
 * Validated DeepSeek output shape (PRD §19.4).
 * Stored only after Zod validation — never raw model text.
 */
export const aiValidatedOutputSchema = z.object({
  executiveSummary: z.string().min(1).max(1200),
  topPriorities: z
    .array(
      z.object({
        findingId: z.string().max(128),
        reason: z.string().max(500),
        recommendedAction: z.string().max(700),
      }),
    )
    .max(5),
  listingReview: z.object({
    clarityScore: z.number().int().min(0).max(10),
    inputClarityScore: z.number().int().min(0).max(10),
    outputClarityScore: z.number().int().min(0).max(10),
    valueScore: z.number().int().min(0).max(10),
    issues: z.array(z.string().max(300)).max(8),
    improvedDescription: z.string().max(1400).nullable(),
  }),
  pricingFeedback: z.object({
    assessment: z.enum(["too_low", "reasonable", "too_high", "insufficient_data"]),
    rationale: z.string().max(700),
  }),
});
export type AiValidatedOutput = z.infer<typeof aiValidatedOutputSchema>;

/** Finding as persisted / returned in domain models (not a raw DB row). */
export const findingDomainSchema = z.object({
  findingKey: z.string().min(1).max(128),
  checkId: z.string().min(1).max(128),
  severity: severitySchema,
  category: findingCategorySchema,
  title: z.string().min(1).max(300),
  summary: z.string().min(1).max(2000),
  evidence: findingEvidenceSchema,
  remediation: z.string().min(1).max(4000),
  penalty: z.number().int().nonnegative().max(100),
  confidence: confidenceSchema,
  source: findingSourceSchema,
  references: z.array(z.string().max(500)).max(20).optional().default([]),
});
export type FindingDomain = z.output<typeof findingDomainSchema>;
export type FindingDomainInput = z.input<typeof findingDomainSchema>;

/** Immutable report snapshot stored in `reports.report_json`. */
export const reportJsonSnapshotSchema = z.object({
  schemaVersion: z.literal("report-v1"),
  auditId: z.string().uuid(),
  generatedAt: z.string().datetime(),
  scoreVersion: z.string().min(1).max(64),
  engineVersion: z.string().min(1).max(64),
  status: z.literal("completed"),
  overallScore: z.number().int().min(0).max(100),
  grade: gradeSchema,
  scoreBreakdown: scoreBreakdownSchema,
  target: z.object({
    /** Display-safe hostname (no credentials). */
    hostname: z.string().min(1).max(255),
    /** Display-safe normalized URL without credentials. */
    displayUrl: z.string().min(1).max(2048),
  }),
  input: auditInputSnapshotSchema,
  findings: z.array(findingDomainSchema).max(200),
  limitations: auditLimitationsSchema,
  metrics: z.object({
    sampleCount: z.number().int().nonnegative().max(10),
    medianTotalMs: z.number().nonnegative().nullable(),
    p95TotalMs: z.number().nonnegative().nullable(),
  }),
  aiEnrichment: z.object({
    status: aiEnrichmentStatusSchema,
    summary: z.string().max(1200).nullable().optional(),
  }),
  visibility: reportVisibilitySchema,
  /** Internal-only fixture marker; never competition language. */
  fixtureKind: z.enum(["development_sample"]).optional(),
});
export type ReportJsonSnapshot = z.infer<typeof reportJsonSnapshotSchema>;

/** Bounded usage event properties — forbid raw secrets/IPs/bodies by shape. */
export const usageEventPropertiesSchema = z
  .record(z.string().max(64), z.union([z.string().max(500), z.number(), z.boolean(), z.null()]))
  .refine((obj) => Object.keys(obj).length <= 32, {
    message: "usage event properties may have at most 32 keys",
  })
  .refine(
    (obj) => {
      const forbidden = [
        "ip",
        "rawIp",
        "password",
        "authorization",
        "apiKey",
        "privateKey",
        "mnemonic",
      ];
      return !Object.keys(obj).some((k) => forbidden.includes(k));
    },
    { message: "usage event properties contain forbidden keys" },
  );
export type UsageEventProperties = z.infer<typeof usageEventPropertiesSchema>;

/** Public-facing report DTO (never a raw DB row). */
export const publicReportDtoSchema = z.object({
  publicSlug: z.string().min(16).max(128),
  visibility: reportVisibilitySchema,
  publishedAt: z.string().datetime().nullable(),
  report: reportJsonSnapshotSchema,
});
export type PublicReportDto = z.infer<typeof publicReportDtoSchema>;

/** Audit domain model for internal services. */
export const auditDomainSchema = z.object({
  id: z.string().uuid(),
  targetId: z.string().uuid(),
  source: auditSourceSchema,
  status: auditStatusSchema,
  auditMode: auditModeSchema,
  scoreVersion: z.string().nullable(),
  engineVersion: z.string().nullable(),
  overallScore: z.number().int().min(0).max(100).nullable(),
  grade: gradeSchema.nullable(),
  requestFingerprint: z.string().min(1),
  idempotencyKeyHash: z.string().nullable(),
  inputSnapshot: auditInputSnapshotSchema,
  scoreBreakdown: scoreBreakdownSchema.nullable(),
  limitations: auditLimitationsSchema,
  errorCode: z.string().nullable(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type AuditDomain = z.infer<typeof auditDomainSchema>;
