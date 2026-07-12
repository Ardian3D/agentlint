/** Conservative Phase 5 AI enrichment limits (deterministic, non-AI). */
export const AI_LIMITS = {
  schemaInputVersion: "ai-input-v1" as const,
  schemaOutputVersion: "ai-enrichment-v1" as const,
  maxFindings: 25,
  maxTitleLength: 200,
  maxSummaryLength: 400,
  maxRemediationLength: 500,
  maxLimitations: 12,
  maxLimitationLength: 300,
  maxEvidenceTypes: 8,
  maxEvidenceTypeLength: 64,
  maxInputBytes: 24_000,
  maxOutputTokens: 1800,
  maxOutputBytes: 16_000,
  maxRetries: 1,
  defaultTimeoutMs: 8_000,
  maxTimeoutMs: 30_000,
  /** Absolute wall-clock budget for one enrichment (prep + attempts + retry delay + validate). */
  defaultTotalDeadlineMs: 20_000,
  maxTotalDeadlineMs: 60_000,
  /** HTTP response body cap for provider envelope (streaming reader). */
  maxProviderResponseBytes: 32_000,
  maxTopPriorities: 5,
  maxStrengths: 5,
  maxImplementationPlan: 5,
  maxProviderRequestsPerEnrichment: 2,
} as const;
