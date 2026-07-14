export {
  createDatabaseClient,
  createDatabaseClientFromEnv,
  type Database,
  type DatabaseClient,
  type DatabasePoolConfig,
  type PersistenceEnv,
} from "./client.js";
export { schema } from "./schema/index.js";
export * from "./schema/index.js";
export { mapAuditRow, mapFindingRow, mapReportRow } from "./mappers.js";
export { AuditTargetRepository } from "./repositories/audit-target-repository.js";
export { AuditRepository } from "./repositories/audit-repository.js";
export { AuditRunRepository } from "./repositories/audit-run-repository.js";
export { FindingRepository } from "./repositories/finding-repository.js";
export { ReportRepository } from "./repositories/report-repository.js";
export { PaymentEventRepository } from "./repositories/payment-event-repository.js";
export {
  PaymentIntentRepository,
  type CreatePaymentIntentInput,
  type PaymentIntentRecord,
} from "./repositories/payment-intent-repository.js";
export {
  AiEnrichmentRepository,
  DEFAULT_AI_CLAIM_LEASE_MS,
  type AiEnrichmentRecord,
  type AiClaimResult,
  type ClaimAiEnrichmentInput,
  type CreateAiEnrichmentInput,
} from "./repositories/ai-enrichment-repository.js";
export { OwnershipChallengeRepository } from "./repositories/ownership-challenge-repository.js";
export { UsageEventRepository } from "./repositories/usage-event-repository.js";
export {
  OperationalControlsRepository,
  type OperationalControlsRecord,
  type OperationalControlsPatch,
} from "./repositories/operational-controls-repository.js";
export {
  TargetDenylistRepository,
  type TargetDenylistRecord,
  type DenylistRuleType,
  type CreateDenylistRuleInput,
} from "./repositories/target-denylist-repository.js";
export {
  OperatorEventRepository,
  type OperatorEventRecord,
  type AppendOperatorEventInput,
  type OperatorEventResult,
} from "./repositories/operator-event-repository.js";
export { ReportPersistenceService } from "./services/report-persistence-service.js";
export {
  ReAuditComparisonService,
  compareAudits,
  compareWithPreviousCompleted,
  type AuditComparison,
} from "./services/re-audit-comparison-service.js";
export {
  sha256Hex,
  hmacSha256Hex,
  hashTarget,
  hashRequestFingerprint,
  hashIdempotencyKey,
  hashPaymentReference,
  hashBadgeToken,
  hashOwnershipToken,
  assertSafeHashSecret,
  safeEqualHex,
} from "./utils/hashing.js";
export {
  generatePublicSlug,
  generatePublicHandle,
  generateBadgeToken,
  generateOwnershipToken,
  PUBLIC_SLUG_BYTES,
  PUBLIC_HANDLE_BYTES,
  BADGE_TOKEN_BYTES,
  entropyBitsFromByteLength,
} from "./utils/public-slug.js";
export {
  assertEvidenceSafe,
  forceRedactEvidence,
  looksSensitive,
  assertNoCredentialsInUrl,
} from "./utils/redaction-guard.js";
export { mapDatabaseError, sanitizeDatabaseMessage } from "./utils/errors.js";
export {
  assertSafeTestDatabaseUrl,
  requireSafeTestDatabaseUrl,
  parseDatabaseUrl,
} from "./utils/test-database-safety.js";
export { requireDatabaseUrl, MissingDatabaseUrlError } from "./utils/require-database-url.js";
