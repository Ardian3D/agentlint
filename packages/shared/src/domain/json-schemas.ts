import { z } from "zod";
import {
  aiEnrichmentStatusSchema,
  auditModeSchema,
  auditSourceSchema,
  auditStatusSchema,
  confidenceSchema,
  findingCategorySchema,
  findingSourceSchema,
  endpointOutcomeSchema,
  gradeSchema,
  readinessVerdictSchema,
  reportVisibilitySchema,
  scoreLabelSchema,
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
 * Category subscores that sum toward the overall numeric hygiene/quality score.
 * Values are 0–100 per category contribution after penalties (engine-defined).
 * Product readiness is a separate deterministic verdict (see endpoint outcome).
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
 * Validated DeepSeek enrichment output (Phase 5 / PRD §19.4 evolved).
 * Stored only after Zod validation — never raw model text.
 *
 * Phase 5 uses `findingKey` (deterministic keys) instead of opaque findingId,
 * and remediation-oriented fields (strengths, implementationPlan) suitable
 * for report-only enrichment without marketplace listing metadata.
 * Strict: no score/grade/severity/penalty/evidence fields allowed.
 *
 * Zero-findings policy (`ai-enrichment-v1`):
 * - `topPriorities` and `implementationPlan` require min length 1 (empty arrays rejected).
 * - When the deterministic audit has zero findings, use sentinel findingKey `"none"`
 *   (and plan findingKeys `["none"]`) — do not invent keys and do not leave arrays empty.
 * - Changing min length to 0 would be a breaking contract change and needs a new schema version.
 */
export const aiValidatedOutputSchema = z
  .object({
    schemaVersion: z.literal("ai-enrichment-v1"),
    executiveSummary: z.string().min(1).max(1200),
    topPriorities: z
      .array(
        z
          .object({
            findingKey: z.string().min(1).max(128),
            rationale: z.string().min(1).max(500),
            suggestedAction: z.string().min(1).max(700),
          })
          .strict(),
      )
      .min(1)
      .max(5),
    strengths: z.array(z.string().min(1).max(300)).min(1).max(5),
    implementationPlan: z
      .array(
        z
          .object({
            order: z.number().int().min(1).max(5),
            findingKeys: z.array(z.string().min(1).max(128)).min(1).max(10),
            action: z.string().min(1).max(700),
            expectedBenefit: z.string().min(1).max(500),
          })
          .strict(),
      )
      .min(1)
      .max(5),
    limitationsNote: z.string().min(1).max(700),
  })
  .strict();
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
  /**
   * Additive endpoint outcome fields (post readiness/hygiene split).
   * Optional for backward-compatible historical snapshots; derived at read time when absent.
   */
  endpointOutcome: endpointOutcomeSchema.optional(),
  readinessVerdict: readinessVerdictSchema.optional(),
  initialHttpStatus: z.number().int().min(100).max(599).nullable().optional(),
  finalHttpStatus: z.number().int().min(100).max(599).nullable().optional(),
  redirectCount: z.number().int().nonnegative().max(20).optional(),
  outcomeReasonCode: z.string().min(1).max(128).optional(),
});
export type ReportJsonSnapshot = z.infer<typeof reportJsonSnapshotSchema>;

/** Safe public presentation of endpoint outcome / readiness (product DTO). */
export const publicEndpointOutcomeViewSchema = z.object({
  endpointOutcome: endpointOutcomeSchema,
  readinessVerdict: readinessVerdictSchema,
  outcomeLabel: z.string().min(1).max(120),
  outcomeExplanation: z.string().min(1).max(500),
  httpStatusLabel: z.string().min(1).max(80).nullable(),
  initialHttpStatus: z.number().int().min(100).max(599).nullable(),
  finalHttpStatus: z.number().int().min(100).max(599).nullable(),
  redirectCount: z.number().int().nonnegative().max(20),
  outcomeReasonCode: z.string().min(1).max(128),
  scoreLabel: scoreLabelSchema,
  scoreMeaning: z.string().min(1).max(300),
  /** True when fields were derived at read time from legacy snapshot evidence. */
  legacyDerived: z.boolean().optional().default(false),
});
export type PublicEndpointOutcomeViewSchema = z.output<typeof publicEndpointOutcomeViewSchema>;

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

/** Public-facing report DTO (never a raw DB row). Legacy/internal composition helper. */
export const publicReportDtoSchema = z.object({
  publicSlug: z.string().min(16).max(128),
  visibility: reportVisibilitySchema,
  publishedAt: z.string().datetime().nullable(),
  report: reportJsonSnapshotSchema,
});
export type PublicReportDto = z.infer<typeof publicReportDtoSchema>;

/**
 * Safe public finding for product surfaces.
 * Omits penalty and internal row IDs. Evidence must already be redacted.
 */
export const publicFindingSchema = z.object({
  findingKey: z.string().min(1).max(128),
  checkId: z.string().min(1).max(128),
  severity: severitySchema,
  category: findingCategorySchema,
  title: z.string().min(1).max(300),
  summary: z.string().min(1).max(2000),
  evidence: findingEvidenceSchema,
  remediation: z.string().min(1).max(4000),
  confidence: confidenceSchema,
  source: findingSourceSchema,
  references: z.array(z.string().max(500)).max(20).optional().default([]),
});
export type PublicFinding = z.output<typeof publicFindingSchema>;

/** Optional AI advisory block composed at read time — never a score source. */
export const publicAiViewSchema = z.object({
  status: z.enum(["not_requested", "pending", "completed", "failed", "skipped"]),
  output: aiValidatedOutputSchema.optional(),
  label: z.literal("advisory_non_scoring").default("advisory_non_scoring"),
});
export type PublicAiView = z.output<typeof publicAiViewSchema>;

/**
 * Safe payment proof on paid settled reports only.
 * Never includes intent id, audit UUID, raw tx payloads, or signatures.
 * Does not affect score/grade/findings/AI.
 */
export const publicPaymentProofSchema = z.object({
  schemaVersion: z.literal("payment-proof-v1"),
  status: z.literal("settled"),
  networkLabel: z.string().min(1).max(64),
  testnet: z.literal(true),
  assetSymbol: z.string().min(1).max(32),
  amountDisplay: z.string().min(1).max(64),
  recipientSummary: z.string().min(1).max(64),
  txHashDisplay: z.string().min(1).max(32).nullable(),
  explorerUrl: z.string().url().max(512).nullable(),
});
export type PublicPaymentProofView = z.infer<typeof publicPaymentProofSchema>;

/**
 * Public report read model (Phase 6).
 * Read-time composition of immutable deterministic snapshot + optional AI enrichment.
 * Never includes internal audit UUID, DB row IDs, raw bodies, or secrets.
 */
export const publicReportViewSchema = z.object({
  schemaVersion: z.literal("public-report-v1"),
  publicHandle: z.string().min(16).max(128),
  status: z.enum(["processing", "completed", "failed", "rejected", "timed_out"]),
  auditStatus: auditStatusSchema,
  visibility: reportVisibilitySchema,
  target: z.object({
    displayUrl: z.string().min(1).max(2048),
    hostname: z.string().min(1).max(255),
    serviceName: z.string().max(200).optional(),
  }),
  score: z
    .object({
      overall: z.number().int().min(0).max(100),
      grade: gradeSchema,
      breakdown: scoreBreakdownSchema,
      engineVersion: z.string().min(1).max(64),
      scoreVersion: z.string().min(1).max(64),
      deterministic: z.literal(true),
      /** Product meaning of the number — readiness vs response hygiene. */
      scoreLabel: scoreLabelSchema.optional(),
      scoreMeaning: z.string().max(300).optional(),
    })
    .nullable(),
  findings: z.array(publicFindingSchema).max(200),
  limitations: auditLimitationsSchema,
  samplingSummary: z
    .object({
      sampleCount: z.number().int().nonnegative().max(10),
      medianTotalMs: z.number().nonnegative().nullable(),
      p95TotalMs: z.number().nonnegative().nullable(),
    })
    .nullable(),
  /**
   * Primary product conclusion for endpoint availability (deterministic).
   * Null only when report is not completed.
   */
  endpointOutcome: publicEndpointOutcomeViewSchema.nullable().optional(),
  ai: publicAiViewSchema,
  generatedAt: z.string().datetime().optional(),
  createdAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
  errorCode: z.string().max(128).nullable().optional(),
  /** Present only for paid settled audits with a linked payment intent. */
  paymentProof: publicPaymentProofSchema.nullable().optional(),
});
export type PublicReportView = z.infer<typeof publicReportViewSchema>;

/** Lightweight public audit status for polling. */
export const publicAuditStatusViewSchema = z.object({
  schemaVersion: z.literal("public-audit-status-v1"),
  publicHandle: z.string().min(16).max(128),
  status: z.enum(["processing", "completed", "failed", "rejected", "timed_out"]),
  auditStatus: auditStatusSchema,
  target: z.object({
    displayUrl: z.string().min(1).max(2048),
    hostname: z.string().min(1).max(255),
  }),
  createdAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
  reportReady: z.boolean(),
  errorCode: z.string().max(128).nullable().optional(),
  /** Present when completed report has been composed with outcome fields. */
  readinessVerdict: readinessVerdictSchema.optional(),
  endpointOutcome: endpointOutcomeSchema.optional(),
  overallScore: z.number().int().min(0).max(100).nullable().optional(),
  grade: gradeSchema.nullable().optional(),
  scoreLabel: scoreLabelSchema.optional(),
});
export type PublicAuditStatusView = z.infer<typeof publicAuditStatusViewSchema>;

/** Audit domain model for internal services. */
export const auditDomainSchema = z.object({
  id: z.string().uuid(),
  targetId: z.string().uuid(),
  source: auditSourceSchema,
  status: auditStatusSchema,
  auditMode: auditModeSchema,
  /** Opaque public handle — safe to expose in share links; never log full value in production. */
  publicHandle: z.string().min(16).max(128),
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
