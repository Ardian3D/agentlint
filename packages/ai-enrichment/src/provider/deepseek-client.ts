import { AI_LIMITS } from "../contracts/limits.js";
import { AiErrorCode } from "../contracts/error-codes.js";
import { readBoundedResponseText } from "./bounded-stream-reader.js";
import {
  AiProviderError,
  mapHttpStatusToProviderError,
  sanitizeProviderErrorMessage,
} from "./errors.js";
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
      const endpoint = new URL("/chat/completions", base);
      if (endpoint.hostname !== base.hostname || endpoint.protocol !== base.protocol) {
        throw new AiProviderError(
          AiErrorCode.AI_CONFIG_INVALID,
          "Provider endpoint host mismatch",
          {
            retryable: false,
          },
        );
      }

      if (request.timeoutMs <= 0) {
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider request timed out", {
          retryable: true,
        });
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), request.timeoutMs);
      const onAbort = () => controller.abort();
      request.signal?.addEventListener("abort", onAbort);

      try {
        const response = await fetchImpl(endpoint.toString(), {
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
            response_format: { type: "json_object" },
          }),
          signal: controller.signal,
          redirect: "error",
        });

        // Stream-bound for both success and non-2xx — never buffer oversized bodies.
        const rawText = await readBoundedResponseText(response, maxResponseBytes, {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw mapHttpStatusToProviderError(response.status, rawText);
        }

        let parsed: {
          choices?: Array<{ message?: { content?: string | null } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          model?: string;
        };
        try {
          parsed = JSON.parse(rawText) as typeof parsed;
        } catch {
          throw new AiProviderError(
            AiErrorCode.AI_MALFORMED_JSON,
            "Provider envelope is not valid JSON",
            { retryable: false },
          );
        }

        const content = parsed.choices?.[0]?.message?.content;
        if (typeof content !== "string") {
          throw new AiProviderError(
            AiErrorCode.AI_EMPTY_OUTPUT,
            "Provider response missing message content",
            { retryable: false },
          );
        }

        return {
          content,
          model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model : model,
          provider: "deepseek",
          usage: {
            inputTokens:
              typeof parsed.usage?.prompt_tokens === "number" ? parsed.usage.prompt_tokens : null,
            outputTokens:
              typeof parsed.usage?.completion_tokens === "number"
                ? parsed.usage.completion_tokens
                : null,
          },
        };
      } catch (error) {
        if (error instanceof AiProviderError) throw error;
        if (error instanceof Error && error.name === "AbortError") {
          throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider request timed out", {
            retryable: true,
          });
        }
        const msg = error instanceof Error ? error.message : "Provider request failed";
        throw new AiProviderError(
          AiErrorCode.AI_PROVIDER_UNAVAILABLE,
          sanitizeProviderErrorMessage(msg),
          { retryable: true },
        );
      } finally {
        clearTimeout(timeout);
        request.signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}
