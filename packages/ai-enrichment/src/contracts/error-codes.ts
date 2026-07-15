/** Safe error codes persisted on ai_enrichments.error_code (never stack/secrets). */
export const AiErrorCode = {
  AI_DISABLED: "AI_DISABLED",
  AI_CONFIG_MISSING_KEY: "AI_CONFIG_MISSING_KEY",
  AI_CONFIG_INVALID: "AI_CONFIG_INVALID",
  AI_SANITIZE_REJECTED: "AI_SANITIZE_REJECTED",
  AI_PAYLOAD_SECRETS: "AI_PAYLOAD_SECRETS",
  AI_TIMEOUT: "AI_TIMEOUT",
  AI_RATE_LIMITED: "AI_RATE_LIMITED",
  AI_PROVIDER_UNAVAILABLE: "AI_PROVIDER_UNAVAILABLE",
  AI_PROVIDER_AUTH: "AI_PROVIDER_AUTH",
  /**
   * Legacy umbrella for invalid JSON. Prefer stage-specific codes below.
   * Still accepted when reading older rows; new code paths should not emit it.
   */
  AI_MALFORMED_JSON: "AI_MALFORMED_JSON",
  /** HTTP body is not a JSON object envelope. */
  AI_PROVIDER_NON_JSON_ENVELOPE: "AI_PROVIDER_NON_JSON_ENVELOPE",
  /** Envelope JSON parsed but missing/invalid OpenAI-compatible shape. */
  AI_PROVIDER_ENVELOPE_INVALID: "AI_PROVIDER_ENVELOPE_INVALID",
  /** choices[0].message.content missing / empty after normalization. */
  AI_CONTENT_MISSING: "AI_CONTENT_MISSING",
  /** Content present but not a string, object, or extractable text parts. */
  AI_CONTENT_NOT_STRING_OR_OBJECT: "AI_CONTENT_NOT_STRING_OR_OBJECT",
  /** Content string is not a single valid JSON object (after fence strip). */
  AI_CONTENT_JSON_INVALID: "AI_CONTENT_JSON_INVALID",
  /** Completion appears truncated (finish_reason length / incomplete braces). */
  AI_CONTENT_TRUNCATED: "AI_CONTENT_TRUNCATED",
  AI_SCHEMA_INVALID: "AI_SCHEMA_INVALID",
  AI_UNKNOWN_FINDING_KEY: "AI_UNKNOWN_FINDING_KEY",
  AI_FORBIDDEN_FIELD: "AI_FORBIDDEN_FIELD",
  AI_OVERSIZED_OUTPUT: "AI_OVERSIZED_OUTPUT",
  AI_EMPTY_OUTPUT: "AI_EMPTY_OUTPUT",
  AI_AUDIT_NOT_COMPLETED: "AI_AUDIT_NOT_COMPLETED",
  AI_AUDIT_NOT_FOUND: "AI_AUDIT_NOT_FOUND",
  AI_REPORT_NOT_FOUND: "AI_REPORT_NOT_FOUND",
  AI_REPORT_INVALID: "AI_REPORT_INVALID",
  AI_REPORT_AUDIT_MISMATCH: "AI_REPORT_AUDIT_MISMATCH",
  AI_IN_PROGRESS: "AI_IN_PROGRESS",
  AI_ALREADY_FAILED: "AI_ALREADY_FAILED",
  AI_CLAIM_HELD: "AI_CLAIM_HELD",
  AI_PERSISTENCE_FAILED: "AI_PERSISTENCE_FAILED",
  AI_INTERNAL: "AI_INTERNAL",
} as const;

export type AiErrorCode = (typeof AiErrorCode)[keyof typeof AiErrorCode];
