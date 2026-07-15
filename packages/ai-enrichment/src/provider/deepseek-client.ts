import { AI_LIMITS } from "../contracts/limits.js";
import { AiErrorCode } from "../contracts/error-codes.js";
import { readBoundedResponseTextWithTiming } from "./bounded-stream-reader.js";
import {
  AiProviderError,
  mapHttpStatusToProviderError,
  sanitizeProviderErrorMessage,
} from "./errors.js";
import { isLikelyTruncatedFinishReason, normalizeMessageContent } from "./response-parser.js";
import {
  describeValueType,
  emptyDiagnostics,
  safeContentType,
  safeRequestIdPrefix,
  sortedObjectKeys,
  type SafeProviderShapeDiagnostics,
} from "./safe-diagnostics.js";
import { elapsedMs, emptyTiming, type ProviderRequestTiming } from "./timing.js";
import type { AiProvider, ProviderCompleteRequest, ProviderCompletionResult } from "./types.js";

/** Production-facing config — no fetch injection. */
export type DeepSeekClientConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  /** Max HTTP response body bytes (default AI_LIMITS.maxProviderResponseBytes). */
  maxResponseBytes?: number;
};

/** Internal/test-only options — not part of public package surface. */
export type DeepSeekClientInternalOptions = DeepSeekClientConfig & {
  fetchImpl?: typeof fetch;
};

function assertSafeBaseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AiProviderError(AiErrorCode.AI_CONFIG_INVALID, "Invalid DEEPSEEK_BASE_URL", {
      retryable: false,
    });
  }
  if (url.protocol !== "https:") {
    throw new AiProviderError(AiErrorCode.AI_CONFIG_INVALID, "DEEPSEEK_BASE_URL must use HTTPS", {
      retryable: false,
    });
  }
  if (url.username || url.password) {
    throw new AiProviderError(
      AiErrorCode.AI_CONFIG_INVALID,
      "DEEPSEEK_BASE_URL must not include credentials",
      { retryable: false },
    );
  }
  return url;
}

/**
 * Isolated DeepSeek OpenAI-compatible chat completions adapter.
 * Does not touch targets, SafeHttpClient, or deterministic scoring.
 *
 * Contract (installed client):
 * - POST {base}/chat/completions
 * - non-streaming JSON body
 * - response_format: json_object (OpenAI-compatible; 400 → AI_CONFIG_INVALID)
 * - body read once via bounded stream reader
 */
export function createDeepSeekClient(config: DeepSeekClientConfig): AiProvider {
  return createDeepSeekClientInternal(config);
}

/**
 * Test factory with fetch injection. Not exported from package root.
 */
export function createDeepSeekClientForTests(config: DeepSeekClientInternalOptions): AiProvider {
  return createDeepSeekClientInternal(config);
}

function createDeepSeekClientInternal(config: DeepSeekClientInternalOptions): AiProvider {
  const base = assertSafeBaseUrl(config.baseUrl.replace(/\/+$/, ""));
  const fetchImpl = config.fetchImpl ?? fetch;
  const model = config.model.trim();
  const maxResponseBytes = config.maxResponseBytes ?? AI_LIMITS.maxProviderResponseBytes;
  if (!model) {
    throw new AiProviderError(AiErrorCode.AI_CONFIG_INVALID, "DEEPSEEK_MODEL is required", {
      retryable: false,
    });
  }
  if (!config.apiKey || !config.apiKey.trim()) {
    throw new AiProviderError(AiErrorCode.AI_CONFIG_MISSING_KEY, "DEEPSEEK_API_KEY is required", {
      retryable: false,
    });
  }

  return {
    name: "deepseek",
    async complete(request: ProviderCompleteRequest): Promise<ProviderCompletionResult> {
      const { startedAtMs, timing } = emptyTiming();
      const endpoint = new URL("/chat/completions", base);
      if (endpoint.hostname !== base.hostname || endpoint.protocol !== base.protocol) {
        throw new AiProviderError(
          AiErrorCode.AI_CONFIG_INVALID,
          "Provider endpoint host mismatch",
          {
            retryable: false,
            timing: finalizeTiming(timing, startedAtMs, "connection"),
          },
        );
      }

      if (request.timeoutMs <= 0) {
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider request timed out", {
          retryable: true,
          timing: finalizeTiming(timing, startedAtMs, "connection"),
        });
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), request.timeoutMs);
      const onAbort = () => controller.abort();
      request.signal?.addEventListener("abort", onAbort);

      try {
        // Non-streaming request only. Body is read once below — never reused on retry
        // (each complete() call issues a fresh fetch).
        let response: Response;
        try {
          response = await fetchImpl(endpoint.toString(), {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: request.messages,
              max_tokens: request.maxOutputTokens,
              temperature: 0,
              stream: false,
              response_format: { type: "json_object" },
            }),
            signal: controller.signal,
            redirect: "error",
          });
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider request timed out", {
              retryable: true,
              timing: finalizeTiming(timing, startedAtMs, "headers"),
            });
          }
          throw error;
        }

        timing.headersReceivedMs = elapsedMs(startedAtMs);

        const baseDiag = emptyDiagnostics({
          stage: "http_received",
          httpStatus: response.status,
          contentType: safeContentType(response.headers),
          requestIdPrefix: safeRequestIdPrefix(response.headers),
        });

        // Stream-bound for both success and non-2xx — never buffer oversized bodies.
        // Body is read exactly once; retries issue a fresh fetch (never reuse this stream).
        let rawText: string;
        try {
          const bodyRead = await readBoundedResponseTextWithTiming(response, maxResponseBytes, {
            signal: controller.signal,
            startedAtMs,
          });
          rawText = bodyRead.text;
          timing.firstBodyChunkMs = bodyRead.firstBodyChunkMs;
          timing.bodyCompleteMs = bodyRead.bodyCompleteMs ?? elapsedMs(startedAtMs);
        } catch (error) {
          if (error instanceof AiProviderError) {
            throw withTiming(error, finalizeTiming(timing, startedAtMs, classifyBodyStage(error)));
          }
          throw error;
        }

        baseDiag.responseByteLength = Buffer.byteLength(rawText, "utf8");

        if (!response.ok) {
          throw withTiming(
            mapHttpStatusToProviderError(response.status, rawText),
            finalizeTiming(timing, startedAtMs, "headers"),
          );
        }

        // Empty 200 body is not a valid OpenAI-compatible envelope.
        if (!rawText.trim()) {
          throw new AiProviderError(
            AiErrorCode.AI_PROVIDER_NON_JSON_ENVELOPE,
            "Provider returned empty HTTP body",
            {
              retryable: false,
              httpStatus: response.status,
              diagnostics: {
                ...baseDiag,
                stage: "envelope_empty_body",
                envelopeJsonOk: false,
                responseByteLength: 0,
              },
              timing: finalizeTiming(timing, startedAtMs, "body_read"),
            },
          );
        }

        const parseStarted = Date.now();
        try {
          const result = parseOpenAiCompatibleEnvelope(rawText, model, baseDiag);
          timing.parseDurationMs = Math.max(0, Date.now() - parseStarted);
          return {
            ...result,
            timing: finalizeTiming(timing, startedAtMs, null),
          };
        } catch (error) {
          timing.parseDurationMs = Math.max(0, Date.now() - parseStarted);
          if (error instanceof AiProviderError) {
            const stage =
              error.diagnostics?.stage?.includes("envelope") ||
              error.code === AiErrorCode.AI_PROVIDER_NON_JSON_ENVELOPE ||
              error.code === AiErrorCode.AI_PROVIDER_ENVELOPE_INVALID
                ? "envelope_parse"
                : error.code === AiErrorCode.AI_CONTENT_TRUNCATED
                  ? "truncation"
                  : "content_parse";
            throw withTiming(error, finalizeTiming(timing, startedAtMs, stage));
          }
          throw error;
        }
      } catch (error) {
        if (error instanceof AiProviderError) {
          if (!error.timing) {
            throw withTiming(error, finalizeTiming(timing, startedAtMs, null));
          }
          throw error;
        }
        if (error instanceof Error && error.name === "AbortError") {
          throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider request timed out", {
            retryable: true,
            timing: finalizeTiming(timing, startedAtMs, "body_wait"),
          });
        }
        const msg = error instanceof Error ? error.message : "Provider request failed";
        throw new AiProviderError(
          AiErrorCode.AI_PROVIDER_UNAVAILABLE,
          sanitizeProviderErrorMessage(msg),
          {
            retryable: true,
            timing: finalizeTiming(timing, startedAtMs, "connection"),
          },
        );
      } finally {
        clearTimeout(timeout);
        request.signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}

function finalizeTiming(
  timing: ProviderRequestTiming,
  startedAtMs: number,
  failureStage: string | null,
): ProviderRequestTiming {
  return {
    ...timing,
    totalDurationMs: elapsedMs(startedAtMs),
    failureStage,
  };
}

function withTiming(error: AiProviderError, timing: ProviderRequestTiming): AiProviderError {
  if (error.timing) return error;
  return new AiProviderError(error.code, error.message, {
    retryable: error.retryable,
    httpStatus: error.httpStatus,
    diagnostics: error.diagnostics,
    timing,
  });
}

function classifyBodyStage(error: AiProviderError): string {
  if (error.code === AiErrorCode.AI_TIMEOUT) {
    // Headers may already be in; treat as body wait/read.
    return "body_wait";
  }
  if (error.code === AiErrorCode.AI_OVERSIZED_OUTPUT) return "body_read";
  return "body_read";
}

/**
 * Parse OpenAI-compatible chat completion envelope into content + usage.
 * Never returns or stores the raw envelope string beyond this function.
 */
export function parseOpenAiCompatibleEnvelope(
  rawText: string,
  configuredModel: string,
  baseDiag: SafeProviderShapeDiagnostics,
): ProviderCompletionResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText) as unknown;
  } catch {
    throw new AiProviderError(
      AiErrorCode.AI_PROVIDER_NON_JSON_ENVELOPE,
      "Provider envelope is not valid JSON",
      {
        retryable: false,
        httpStatus: baseDiag.httpStatus,
        diagnostics: {
          ...baseDiag,
          stage: "envelope_json_parse",
          envelopeJsonOk: false,
          responseByteLength: Buffer.byteLength(rawText, "utf8"),
        },
      },
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AiProviderError(
      AiErrorCode.AI_PROVIDER_ENVELOPE_INVALID,
      "Provider envelope root must be an object",
      {
        retryable: false,
        httpStatus: baseDiag.httpStatus,
        diagnostics: {
          ...baseDiag,
          stage: "envelope_root_type",
          envelopeJsonOk: true,
          topLevelKeys: sortedObjectKeys(parsed),
        },
      },
    );
  }

  const envelope = parsed as Record<string, unknown>;
  const topLevelKeys = sortedObjectKeys(envelope);
  const choicesRaw = envelope.choices;
  const choicesType = describeValueType(choicesRaw);
  const choicesCount = Array.isArray(choicesRaw) ? choicesRaw.length : null;

  if (!Array.isArray(choicesRaw)) {
    throw new AiProviderError(
      AiErrorCode.AI_PROVIDER_ENVELOPE_INVALID,
      "Provider envelope missing choices array",
      {
        retryable: false,
        httpStatus: baseDiag.httpStatus,
        diagnostics: {
          ...baseDiag,
          stage: "envelope_choices_missing",
          envelopeJsonOk: true,
          topLevelKeys,
          choicesType,
          choicesCount,
        },
      },
    );
  }
  if (choicesRaw.length === 0) {
    throw new AiProviderError(
      AiErrorCode.AI_PROVIDER_ENVELOPE_INVALID,
      "Provider envelope has empty choices",
      {
        retryable: false,
        httpStatus: baseDiag.httpStatus,
        diagnostics: {
          ...baseDiag,
          stage: "envelope_choices_empty",
          envelopeJsonOk: true,
          topLevelKeys,
          choicesType: "array",
          choicesCount: 0,
        },
      },
    );
  }

  const first = choicesRaw[0];
  if (!first || typeof first !== "object" || Array.isArray(first)) {
    throw new AiProviderError(
      AiErrorCode.AI_PROVIDER_ENVELOPE_INVALID,
      "Provider choice[0] is not an object",
      {
        retryable: false,
        httpStatus: baseDiag.httpStatus,
        diagnostics: {
          ...baseDiag,
          stage: "envelope_choice0_type",
          envelopeJsonOk: true,
          topLevelKeys,
          choicesType: "array",
          choicesCount,
        },
      },
    );
  }

  const choice = first as Record<string, unknown>;
  const finishReason =
    typeof choice.finish_reason === "string"
      ? choice.finish_reason.slice(0, 40)
      : typeof envelope.finish_reason === "string"
        ? String(envelope.finish_reason).slice(0, 40)
        : null;

  const message = choice.message;
  const hasMessage = message != null && typeof message === "object" && !Array.isArray(message);
  if (!hasMessage) {
    throw new AiProviderError(
      AiErrorCode.AI_PROVIDER_ENVELOPE_INVALID,
      "Provider choice[0].message missing",
      {
        retryable: false,
        httpStatus: baseDiag.httpStatus,
        diagnostics: {
          ...baseDiag,
          stage: "envelope_message_missing",
          envelopeJsonOk: true,
          topLevelKeys,
          choicesType: "array",
          choicesCount,
          hasMessage: false,
          finishReason,
        },
      },
    );
  }

  const msg = message as Record<string, unknown>;
  const contentRaw = msg.content;
  const contentValueType = describeValueType(contentRaw);

  const diagAfterMessage: SafeProviderShapeDiagnostics = {
    ...baseDiag,
    stage: "message_content",
    envelopeJsonOk: true,
    topLevelKeys,
    choicesType: "array",
    choicesCount,
    hasMessage: true,
    contentValueType,
    finishReason,
    appearsTruncated: isLikelyTruncatedFinishReason(finishReason),
  };

  // Normalize content (string | object | text parts) before truncation checks.
  let content: string;
  try {
    content = normalizeMessageContent(contentRaw, diagAfterMessage);
  } catch (error) {
    if (error instanceof AiProviderError && isLikelyTruncatedFinishReason(finishReason)) {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_TRUNCATED,
        "Provider content missing or incomplete (finish_reason=length)",
        {
          retryable: true,
          httpStatus: baseDiag.httpStatus,
          diagnostics: {
            ...diagAfterMessage,
            stage: "content_truncated_finish_reason",
            appearsTruncated: true,
          },
        },
      );
    }
    throw error;
  }

  diagAfterMessage.contentCharLength = content.length;
  diagAfterMessage.contentStartsWithFence = /^```/.test(content.trim());

  const usageObj =
    envelope.usage && typeof envelope.usage === "object" && !Array.isArray(envelope.usage)
      ? (envelope.usage as Record<string, unknown>)
      : null;

  const returnedModel =
    typeof envelope.model === "string" && envelope.model.trim()
      ? envelope.model.trim()
      : configuredModel;

  return {
    content,
    model: returnedModel,
    provider: "deepseek",
    finishReason,
    diagnostics: {
      ...diagAfterMessage,
      stage: "envelope_ok",
    },
    usage: {
      inputTokens:
        typeof usageObj?.prompt_tokens === "number" ? (usageObj.prompt_tokens as number) : null,
      outputTokens:
        typeof usageObj?.completion_tokens === "number"
          ? (usageObj.completion_tokens as number)
          : null,
    },
  };
}
