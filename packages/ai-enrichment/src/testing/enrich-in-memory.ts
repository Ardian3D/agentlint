/**
 * Internal offline enrichment helper for fixtures and unit tests.
 * Accepts ReportJsonSnapshot intentionally — production service never does.
 * Not exported from package root.
 *
 * Uses the same prepareAiProviderInput pipeline as production.
 */
import type { AiValidatedOutput, ReportJsonSnapshot } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AI_LIMITS } from "../contracts/limits.js";
import { AiProviderError } from "../provider/errors.js";
import type { AiProvider } from "../provider/types.js";
import { EnrichmentDeadline, sleepUntil } from "../service/deadline.js";
import { prepareAiProviderInput } from "../service/prepare-ai-input.js";
import { validateEnrichmentOutput } from "../service/validate-enrichment-output.js";

export async function enrichInMemory(args: {
  report: ReportJsonSnapshot;
  provider: AiProvider;
  timeoutMs?: number;
  totalDeadlineMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  maxInputBytes?: number;
  maxOutputTokens?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}): Promise<{
  status: "completed" | "failed";
  output: AiValidatedOutput | null;
  errorCode: string | null;
  providerCalled: boolean;
  model?: string | null;
  provider?: string | null;
  usage?: { inputTokens: number | null; outputTokens: number | null };
  callCount?: number;
}> {
  const sleep = args.sleep;
  const maxRetries = args.maxRetries ?? AI_LIMITS.maxRetries;
  const retryDelayMs = args.retryDelayMs ?? 0;
  const timeoutMs = args.timeoutMs ?? AI_LIMITS.defaultTimeoutMs;
  const totalDeadlineMs = args.totalDeadlineMs ?? AI_LIMITS.defaultTotalDeadlineMs;
  const maxOutputTokens = args.maxOutputTokens ?? AI_LIMITS.maxOutputTokens;
  const now = args.now ?? (() => Date.now());

  const deadline = new EnrichmentDeadline(totalDeadlineMs, now);

  let prepared;
  try {
    prepared = prepareAiProviderInput(args.report, {
      maxInputBytes: args.maxInputBytes ?? AI_LIMITS.maxInputBytes,
    });
  } catch (error) {
    return {
      status: "failed",
      output: null,
      errorCode: error instanceof AiProviderError ? error.code : AiErrorCode.AI_SANITIZE_REJECTED,
      providerCalled: false,
    };
  }

  const { input, messages, knownFindingKeys } = prepared;
  const maxAttempts = 1 + maxRetries;
  let lastError: AiProviderError | null = null;
  let providerCalled = false;
  let modelUsed: string | null = null;
  let providerName: string | null = null;
  let usage = { inputTokens: null as number | null, outputTokens: null as number | null };

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      if (attempt > 0) {
        await sleepUntil(retryDelayMs, {
          deadline,
          sleepImpl: sleep,
        });
      }

      const attemptTimeout = deadline.providerTimeoutMs(timeoutMs);
      if (attemptTimeout <= 0) {
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment total deadline exceeded", {
          retryable: false,
        });
      }

      providerCalled = true;
      const completion = await args.provider.complete({
        messages,
        input,
        maxOutputTokens,
        timeoutMs: attemptTimeout,
      });
      usage = {
        inputTokens: completion.usage.inputTokens,
        outputTokens: completion.usage.outputTokens,
      };
      modelUsed = completion.model || modelUsed;
      providerName = completion.provider || providerName;

      deadline.assertNotExpired("Enrichment total deadline exceeded before validation");
      const output = validateEnrichmentOutput(completion.content, knownFindingKeys);
      return {
        status: "completed",
        output,
        errorCode: null,
        providerCalled,
        model: modelUsed,
        provider: providerName,
        usage,
      };
    } catch (error) {
      lastError =
        error instanceof AiProviderError
          ? error
          : new AiProviderError(AiErrorCode.AI_INTERNAL, "failed", { retryable: false });
      if (lastError.code === AiErrorCode.AI_TIMEOUT && !lastError.retryable) {
        break;
      }
      if (!lastError.retryable || attempt >= maxAttempts - 1) break;
      if (deadline.isExpired()) {
        lastError = new AiProviderError(
          AiErrorCode.AI_TIMEOUT,
          "Enrichment total deadline exceeded",
          { retryable: false },
        );
        break;
      }
    }
  }

  return {
    status: "failed",
    output: null,
    errorCode: lastError?.code ?? AiErrorCode.AI_INTERNAL,
    providerCalled,
    model: modelUsed,
    provider: providerName,
    usage,
  };
}
