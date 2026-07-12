/**
 * Internal offline enrichment helper for fixtures and unit tests.
 * Accepts ReportJsonSnapshot intentionally — production service never does.
 * Not exported from package root.
 */
import type { AiValidatedOutput, ReportJsonSnapshot } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AI_LIMITS } from "../contracts/limits.js";
import { buildEnrichmentMessages } from "../prompt/build-prompt.js";
import { buildSanitizedAiInput } from "../prompt/sanitize-input.js";
import { AiProviderError } from "../provider/errors.js";
import type { AiProvider } from "../provider/types.js";
import { knownFindingKeysFromInput } from "../service/build-enrichment-input.js";
import { validateEnrichmentOutput } from "../service/validate-enrichment-output.js";

export async function enrichInMemory(args: {
  report: ReportJsonSnapshot;
  provider: AiProvider;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{
  status: "completed" | "failed";
  output: AiValidatedOutput | null;
  errorCode: string | null;
  providerCalled: boolean;
  callCount?: number;
}> {
  const sleep = args.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const maxRetries = args.maxRetries ?? AI_LIMITS.maxRetries;
  const retryDelayMs = args.retryDelayMs ?? 0;

  let input;
  try {
    input = buildSanitizedAiInput(args.report);
  } catch (error) {
    return {
      status: "failed",
      output: null,
      errorCode: error instanceof AiProviderError ? error.code : AiErrorCode.AI_SANITIZE_REJECTED,
      providerCalled: false,
    };
  }

  const knownKeys = knownFindingKeysFromInput(input);
  const messages = buildEnrichmentMessages(input);
  const maxAttempts = 1 + maxRetries;
  let lastError: AiProviderError | null = null;
  let providerCalled = false;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      if (attempt > 0) await sleep(retryDelayMs);
      providerCalled = true;
      const completion = await args.provider.complete({
        messages,
        input,
        maxOutputTokens: AI_LIMITS.maxOutputTokens,
        timeoutMs: args.timeoutMs ?? AI_LIMITS.defaultTimeoutMs,
      });
      const output = validateEnrichmentOutput(completion.content, knownKeys);
      return { status: "completed", output, errorCode: null, providerCalled };
    } catch (error) {
      lastError =
        error instanceof AiProviderError
          ? error
          : new AiProviderError(AiErrorCode.AI_INTERNAL, "failed", { retryable: false });
      if (!lastError.retryable || attempt >= maxAttempts - 1) break;
    }
  }

  return {
    status: "failed",
    output: null,
    errorCode: lastError?.code ?? AiErrorCode.AI_INTERNAL,
    providerCalled,
  };
}
