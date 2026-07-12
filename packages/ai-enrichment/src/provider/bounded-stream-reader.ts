import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "./errors.js";

/**
 * Stream-read a Fetch Response body, counting bytes per chunk.
 * Aborts/cancels as soon as maxBytes is exceeded — does not buffer an oversized body.
 */
export async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
  options: { signal?: AbortSignal } = {},
): Promise<string> {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new AiProviderError(AiErrorCode.AI_CONFIG_INVALID, "maxBytes must be positive", {
      retryable: false,
    });
  }

  if (options.signal?.aborted) {
    throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
      retryable: true,
    });
  }

  // Prefer streaming reader when available.
  const body = response.body;
  if (!body || typeof body.getReader !== "function") {
    // Fallback for environments without streams (still bound length after full read).
    const buf = await response.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      throw new AiProviderError(
        AiErrorCode.AI_OVERSIZED_OUTPUT,
        "Provider HTTP body exceeds limit",
        { retryable: false },
      );
    }
    return new TextDecoder("utf-8").decode(buf);
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const decoder = new TextDecoder("utf-8");

  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    for (;;) {
      if (options.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
          retryable: true,
        });
      }

      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new AiProviderError(
          AiErrorCode.AI_OVERSIZED_OUTPUT,
          "Provider HTTP body exceeds limit",
          { retryable: false },
        );
      }
      chunks.push(value);
    }

    if (chunks.length === 0) return "";
    if (chunks.length === 1) return decoder.decode(chunks[0]);

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return decoder.decode(merged);
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      // ignore if already released/cancelled
    }
  }
}
