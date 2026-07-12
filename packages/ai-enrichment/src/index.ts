/** Production exports for constrained DeepSeek enrichment (Phase 5). */
export { AI_LIMITS } from "./contracts/limits.js";
export { AiErrorCode, type AiErrorCode as AiErrorCodeType } from "./contracts/error-codes.js";
export {
  aiEnrichmentInputSchema,
  aiEnrichmentOutputSchema,
  type AiEnrichmentInput,
  type AiEnrichmentOutput,
} from "./contracts/schemas.js";

export { createDeepSeekClient, type DeepSeekClientConfig } from "./provider/deepseek-client.js";
export { AiProviderError, sanitizeProviderErrorMessage } from "./provider/errors.js";
export type {
  AiProvider,
  ProviderCompleteRequest,
  ProviderCompletionResult,
} from "./provider/types.js";

export {
  loadAiEnrichmentConfig,
  assertConfigReadyForLiveCall,
  aiEnrichmentEnvSchema,
  type AiEnrichmentConfig,
} from "./service/config.js";
export {
  AiEnrichmentService,
  type EnrichmentServiceDeps,
  type RunEnrichmentRequest,
  type EnrichmentResult,
} from "./service/enrichment-service.js";
export { loadImmutableReportForEnrichment } from "./service/load-immutable-report.js";
export {
  prepareAiProviderInput,
  type PrepareAiProviderInputOptions,
  type PreparedAiProviderInput,
} from "./service/prepare-ai-input.js";
export {
  buildEnrichmentInput,
  knownFindingKeysFromInput,
} from "./service/build-enrichment-input.js";
export { validateEnrichmentOutput } from "./service/validate-enrichment-output.js";
export { EnrichmentDeadline } from "./service/deadline.js";

export {
  buildSanitizedAiInput,
  assertAiPayloadContainsNoSecrets,
  scrubUntrustedText,
  stripControlCharacters,
} from "./prompt/sanitize-input.js";
export { buildEnrichmentMessages, getUntrustedDelimiters } from "./prompt/build-prompt.js";
export { AI_SYSTEM_PROMPT } from "./prompt/system-prompt.js";
