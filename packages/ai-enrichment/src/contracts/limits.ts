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
  /** Default max completion tokens; compact live path may use ~700–1000 via config/CLI. */
  maxOutputTokens: 1800,
  /** Preferred compact advisory target for live measurement / lower latency. */
  compactOutputTokens: 900,
  maxOutputBytes: 16_000,
  /**
   * Default max retries after first attempt (so max provider calls = 1 + maxRetries).
   * Retry only retryable codes (429, selected 5xx, truncation). Full timeouts are
   * expensive; total deadline still caps a second attempt.
   */
  maxRetries: 1,
  /**
   * Per-attempt timeout. Live measurement (deepseek-v4-flash, compact JSON):
   * headers ~0.3s, body complete ~9.7s. 30s leaves headroom without unbounded wait.
   */
  defaultTimeoutMs: 30_000,
  /** Max per-attempt timeout allowed by config/CLI. */
  maxTimeoutMs: 30_000,
  /**
   * Absolute wall-clock budget for one enrichment (prep + attempts + retry delay + validate).
   * Sized for one comfortable attempt plus bounded transient retry.
   */
  defaultTotalDeadlineMs: 40_000,
  maxTotalDeadlineMs: 60_000,
  /** HTTP response body cap for provider envelope (streaming reader). */
  maxProviderResponseBytes: 32_000,
  maxTopPriorities: 5,
  maxStrengths: 5,
  maxImplementationPlan: 5,
  maxProviderRequestsPerEnrichment: 2,
} as const;
