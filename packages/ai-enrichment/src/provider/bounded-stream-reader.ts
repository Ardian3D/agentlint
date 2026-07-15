import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "./errors.js";

/**
 * Stream-read a Fetch Response body, counting bytes per chunk.
 * Aborts/cancels as soon as maxBytes is exceeded — does not buffer an oversized body.
 *
 * Critical: if the AbortSignal fires during the read, this MUST throw AI_TIMEOUT.
 * Cancelling a ReadableStream often resolves subsequent `read()` with `{ done: true }`,
 * which must not be treated as a successful empty/partial body (that previously
 * collapsed into malformed-JSON failures).
 */

export type BoundedReadResult = {
  text: string;
  /** Elapsed ms from request start to first non-empty body chunk, when known. */
  firstBodyChunkMs: number | null;
  /** Elapsed ms from request start to body complete. */
  bodyCompleteMs: number | null;
};

export async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
  options: {
    signal?: AbortSignal;
    /** Wall-clock origin for first-chunk / complete timing (Date.now() at request start). */
    startedAtMs?: number;
  } = {},
): Promise<string> {
  const result = await readBoundedResponseTextWithTiming(response, maxBytes, options);
  return result.text;
}

/**
 * Stream-read with optional first-chunk timing. Prefer this when measuring latency.
 */
export async function readBoundedResponseTextWithTiming(
  response: Response,
  maxBytes: number,
  options: {
    signal?: AbortSignal;
    startedAtMs?: number;
  } = {},
): Promise<BoundedReadResult> {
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

  const origin = options.startedAtMs;
  const elapsed = (): number | null =>
    origin != null && Number.isFinite(origin) ? Math.max(0, Date.now() - origin) : null;

  // Prefer streaming reader when available.
  const body = response.body;
  if (!body || typeof body.getReader !== "function") {
    // Fallback for environments without streams (still bound length after full read).
    // firstBodyChunk is not separately observable — set equal to body complete.
    try {
      const buf = await response.arrayBuffer();
      if (options.signal?.aborted) {
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
          retryable: true,
        });
      }
      if (buf.byteLength > maxBytes) {
        throw new AiProviderError(
          AiErrorCode.AI_OVERSIZED_OUTPUT,
          "Provider HTTP body exceeds limit",
          { retryable: false },
        );
      }
      const completeMs = elapsed();
      return {
        text: new TextDecoder("utf-8").decode(buf),
        firstBodyChunkMs: completeMs,
        bodyCompleteMs: completeMs,
      };
    } catch (error) {
      if (error instanceof AiProviderError) throw error;
      if (options.signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
          retryable: true,
        });
      }
      throw error;
    }
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let aborted = false;
  let firstBodyChunkMs: number | null = null;
  const decoder = new TextDecoder("utf-8");

  const onAbort = () => {
    aborted = true;
    void reader.cancel().catch(() => undefined);
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    for (;;) {
      if (aborted || options.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
          retryable: true,
        });
      }

      let done = false;
      let value: Uint8Array | undefined;
      try {
        const readResult = await reader.read();
        done = readResult.done;
        value = readResult.value;
      } catch (error) {
        if (
          aborted ||
          options.signal?.aborted ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
            retryable: true,
          });
        }
        throw error;
      }

      // Cancel often resolves remaining reads as done — never treat that as a full body.
      if (aborted || options.signal?.aborted) {
        throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
          retryable: true,
        });
      }
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (firstBodyChunkMs == null) {
        firstBodyChunkMs = elapsed();
      }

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

    if (aborted || options.signal?.aborted) {
      throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Provider body read aborted", {
        retryable: true,
      });
    }

    const bodyCompleteMs = elapsed();
    if (chunks.length === 0) {
      return { text: "", firstBodyChunkMs, bodyCompleteMs };
    }
    if (chunks.length === 1) {
      return {
        text: decoder.decode(chunks[0]),
        firstBodyChunkMs,
        bodyCompleteMs,
      };
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return {
      text: decoder.decode(merged),
      firstBodyChunkMs,
      bodyCompleteMs,
    };
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      // ignore if already released/cancelled
    }
  }
}
