import { z } from "zod";
import { AI_LIMITS } from "../contracts/limits.js";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "../provider/errors.js";

const booleanFromString = z.union([z.boolean(), z.string()]).transform((value) => {
  if (typeof value === "boolean") return value;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off", ""].includes(normalized)) return false;
  throw new Error(`Invalid boolean value: ${value}`);
});

export const aiEnrichmentEnvSchema = z.object({
  AI_ENRICHMENT_ENABLED: booleanFromString.default(false),
  DEEPSEEK_API_KEY: z.string().optional().default(""),
  DEEPSEEK_BASE_URL: z.string().url().default("https://api.deepseek.com"),
  DEEPSEEK_MODEL: z.string().min(1).default("deepseek-v4-flash"),
  AI_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(AI_LIMITS.maxTimeoutMs)
    .default(AI_LIMITS.defaultTimeoutMs),
  /** Alias from PRD DEEPSEEK_TIMEOUT_MS if AI_TIMEOUT_MS unset. */
  DEEPSEEK_TIMEOUT_MS: z.coerce.number().int().positive().max(AI_LIMITS.maxTimeoutMs).optional(),
  AI_MAX_INPUT_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .max(100_000)
    .default(AI_LIMITS.maxInputBytes),
  AI_MAX_OUTPUT_TOKENS: z.coerce
    .number()
    .int()
    .positive()
    .max(8000)
    .default(AI_LIMITS.maxOutputTokens),
  DEEPSEEK_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().max(8000).optional(),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(2).default(AI_LIMITS.maxRetries),
  AI_TOTAL_DEADLINE_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(AI_LIMITS.maxTotalDeadlineMs)
    .default(AI_LIMITS.defaultTotalDeadlineMs),
  AI_MAX_ESTIMATED_COST_USD_PER_AUDIT: z.coerce.number().nonnegative().optional(),
});

export type AiEnrichmentConfig = {
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  /** Absolute wall-clock budget for the entire enrichment (not reset on retry). */
  totalDeadlineMs: number;
  maxInputBytes: number;
  maxOutputTokens: number;
  maxRetries: number;
  maxEstimatedCostUsd: number | null;
};

export function loadAiEnrichmentConfig(
  source: NodeJS.ProcessEnv = process.env,
): AiEnrichmentConfig {
  const parsed = aiEnrichmentEnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new AiProviderError(AiErrorCode.AI_CONFIG_INVALID, `Invalid AI config: ${details}`, {
      retryable: false,
    });
  }
  const d = parsed.data;
  const timeoutMs = d.AI_TIMEOUT_MS || d.DEEPSEEK_TIMEOUT_MS || AI_LIMITS.defaultTimeoutMs;
  const maxOutputTokens =
    d.AI_MAX_OUTPUT_TOKENS || d.DEEPSEEK_MAX_OUTPUT_TOKENS || AI_LIMITS.maxOutputTokens;

  return {
    enabled: d.AI_ENRICHMENT_ENABLED,
    apiKey: d.DEEPSEEK_API_KEY ?? "",
    baseUrl: d.DEEPSEEK_BASE_URL,
    model: d.DEEPSEEK_MODEL,
    timeoutMs,
    totalDeadlineMs: d.AI_TOTAL_DEADLINE_MS,
    maxInputBytes: d.AI_MAX_INPUT_BYTES,
    maxOutputTokens,
    maxRetries: d.AI_MAX_RETRIES,
    maxEstimatedCostUsd: d.AI_MAX_ESTIMATED_COST_USD_PER_AUDIT ?? null,
  };
}

export function assertConfigReadyForLiveCall(config: AiEnrichmentConfig): void {
  if (!config.enabled) {
    throw new AiProviderError(AiErrorCode.AI_DISABLED, "AI enrichment is disabled", {
      retryable: false,
    });
  }
  if (!config.apiKey.trim()) {
    throw new AiProviderError(
      AiErrorCode.AI_CONFIG_MISSING_KEY,
      "DEEPSEEK_API_KEY required when AI is enabled",
      { retryable: false },
    );
  }
}
