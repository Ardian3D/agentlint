import { pgEnum } from "drizzle-orm/pg-core";

export const auditSourceEnum = pgEnum("audit_source", ["web", "okx_a2mcp", "internal"]);

export const auditStatusEnum = pgEnum("audit_status", [
  "pending",
  "running",
  "completed",
  "failed",
  "rejected",
  "timed_out",
]);

export const auditModeEnum = pgEnum("audit_mode", ["passive_public", "verified_active"]);

export const reportVisibilityEnum = pgEnum("report_visibility", ["private", "unlisted", "public"]);

export const severityEnum = pgEnum("severity", ["critical", "high", "medium", "low", "info"]);

export const findingCategoryEnum = pgEnum("finding_category", [
  "reliability",
  "api_correctness",
  "security_hygiene",
  "agent_usability",
  "marketplace_readiness",
  "payment_readiness",
]);

export const findingSourceEnum = pgEnum("finding_source", ["deterministic", "deepseek"]);

export const confidenceEnum = pgEnum("confidence", ["high", "medium", "low"]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "pending",
  "verified",
  "settled",
  "failed",
  "not_required",
  "refunded",
]);

export const aiEnrichmentStatusEnum = pgEnum("ai_enrichment_status", [
  "pending",
  "completed",
  "failed",
  "skipped",
]);

export const ownershipChallengeStatusEnum = pgEnum("ownership_challenge_status", [
  "pending",
  "verified",
  "expired",
  "failed",
]);

export const ownershipChallengeMethodEnum = pgEnum("ownership_challenge_method", [
  "well_known_file",
  "dns_txt",
  "http_header",
  "meta_tag",
]);

export const gradeEnum = pgEnum("grade", ["A", "B", "C", "D", "F"]);
