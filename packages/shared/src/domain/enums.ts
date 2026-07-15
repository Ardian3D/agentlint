import { z } from "zod";

/** How the audit was requested. */
export const auditSourceSchema = z.enum(["web", "okx_a2mcp", "internal"]);
export type AuditSource = z.infer<typeof auditSourceSchema>;

/**
 * Lifecycle status of an audit.
 * Valid transitions are enforced in persistence (see audit state machine).
 */
export const auditStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "failed",
  "rejected",
  "timed_out",
]);
export type AuditStatus = z.infer<typeof auditStatusSchema>;

/**
 * Audit mode. `verified_active` exists in the contract for future phases
 * and must not be executed by the engine in MVP passive mode.
 */
export const auditModeSchema = z.enum(["passive_public", "verified_active"]);
export type AuditMode = z.infer<typeof auditModeSchema>;

/** Report visibility. Product default is `unlisted`. */
export const reportVisibilitySchema = z.enum(["private", "unlisted", "public"]);
export type ReportVisibility = z.infer<typeof reportVisibilitySchema>;

export const severitySchema = z.enum(["critical", "high", "medium", "low", "info"]);
export type Severity = z.infer<typeof severitySchema>;

export const findingCategorySchema = z.enum([
  "reliability",
  "api_correctness",
  "security_hygiene",
  "agent_usability",
  "marketplace_readiness",
  "payment_readiness",
]);
export type FindingCategory = z.infer<typeof findingCategorySchema>;

export const findingSourceSchema = z.enum(["deterministic", "deepseek"]);
export type FindingSource = z.infer<typeof findingSourceSchema>;

export const confidenceSchema = z.enum(["high", "medium", "low"]);
export type Confidence = z.infer<typeof confidenceSchema>;

/**
 * Payment lifecycle. Includes `not_required` for free-preview / internal audits.
 * Asset is free-form text (never hard-coded to a single token).
 */
export const paymentStatusSchema = z.enum([
  "pending",
  "verified",
  "settled",
  "failed",
  "not_required",
  "refunded",
]);
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export const aiEnrichmentStatusSchema = z.enum(["pending", "completed", "failed", "skipped"]);
export type AiEnrichmentStatus = z.infer<typeof aiEnrichmentStatusSchema>;

export const ownershipChallengeStatusSchema = z.enum(["pending", "verified", "expired", "failed"]);
export type OwnershipChallengeStatus = z.infer<typeof ownershipChallengeStatusSchema>;

export const ownershipChallengeMethodSchema = z.enum([
  "well_known_file",
  "dns_txt",
  "http_header",
  "meta_tag",
]);
export type OwnershipChallengeMethod = z.infer<typeof ownershipChallengeMethodSchema>;

/** Grade letters only. Null while audit is incomplete. */
export const gradeSchema = z.enum(["A", "B", "C", "D", "F"]);
export type Grade = z.infer<typeof gradeSchema>;

/**
 * Deterministic endpoint outcome for the audited request path.
 * Derived only from engine evidence — never from AI.
 * Distinct from numeric hygiene score / letter grade.
 */
export const endpointOutcomeSchema = z.enum([
  "success",
  "redirect_success",
  "redirect_attention",
  "authentication_required",
  "forbidden",
  "not_found",
  "gone",
  "rate_limited",
  "client_error",
  "server_error",
  "dns_failure",
  "connection_failure",
  "tls_failure",
  "timeout",
  "response_too_large",
  "safety_blocked",
  "unreachable",
  "unknown",
]);
export type EndpointOutcome = z.infer<typeof endpointOutcomeSchema>;

/**
 * Product readiness verdict for the exact requested endpoint.
 * Primary public conclusion — separate from response hygiene score.
 */
export const readinessVerdictSchema = z.enum([
  "ready",
  "ready_with_attention",
  "protected",
  "temporarily_unavailable",
  "not_ready",
  "blocked_for_safety",
  "unknown",
]);
export type ReadinessVerdict = z.infer<typeof readinessVerdictSchema>;

/** What the numeric score means in product copy. */
export const scoreLabelSchema = z.enum(["readiness_score", "response_hygiene"]);
export type ScoreLabel = z.infer<typeof scoreLabelSchema>;

/** Bounded usage event names used by product analytics (expand carefully). */
export const usageEventNameSchema = z.enum([
  "audit.created",
  "audit.completed",
  "audit.failed",
  "audit.rejected",
  "report.finalized",
  "report.viewed",
  "report.visibility_changed",
  "payment.verified",
  "ai.enrichment.completed",
  "ai.enrichment.failed",
  "seed.fixture_loaded",
]);
export type UsageEventName = z.infer<typeof usageEventNameSchema>;

export const AUDIT_SOURCES = auditSourceSchema.options;
export const AUDIT_STATUSES = auditStatusSchema.options;
export const AUDIT_MODES = auditModeSchema.options;
export const REPORT_VISIBILITIES = reportVisibilitySchema.options;
export const SEVERITIES = severitySchema.options;
export const FINDING_CATEGORIES = findingCategorySchema.options;
export const FINDING_SOURCES = findingSourceSchema.options;
export const CONFIDENCES = confidenceSchema.options;
export const PAYMENT_STATUSES = paymentStatusSchema.options;
export const AI_ENRICHMENT_STATUSES = aiEnrichmentStatusSchema.options;
export const OWNERSHIP_CHALLENGE_STATUSES = ownershipChallengeStatusSchema.options;
export const OWNERSHIP_CHALLENGE_METHODS = ownershipChallengeMethodSchema.options;
export const GRADES = gradeSchema.options;
export const ENDPOINT_OUTCOMES = endpointOutcomeSchema.options;
export const READINESS_VERDICTS = readinessVerdictSchema.options;
export const SCORE_LABELS = scoreLabelSchema.options;
export const USAGE_EVENT_NAMES = usageEventNameSchema.options;
