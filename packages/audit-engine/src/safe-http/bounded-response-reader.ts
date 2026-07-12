import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import { destroyResponseStream } from "./destroy-stream.js";

/**
 * Read a stream until maxBytes. Throws TARGET_RESPONSE_TOO_LARGE if exceeded.
 * Counts application bytes after transport decoding (identity encoding in Phase 3).
 */
export async function readBoundedBody(
  stream: AsyncIterable<Buffer | Uint8Array | string> | NodeJS.ReadableStream,
  maxBytes: number,
  options: { bodyTimeoutMs: number; signal?: AbortSignal } = { bodyTimeoutMs: 15_000 },
): Promise<{ body: Buffer; byteLength: number }> {
  const chunks: Buffer[] = [];
  let total = 0;
  const timeoutMs = options.bodyTimeoutMs;

  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      finish(
        new TargetSafetyError(TargetSafetyErrorCode.TARGET_TIMEOUT, "Response body read timed out"),
      );
    }, timeoutMs);
    timer.unref?.();

    const onAbort = () => {
      finish(
        new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_TIMEOUT,
          "Response body aborted by total deadline",
        ),
      );
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      destroyResponseStream(stream as NodeJS.ReadableStream);
      if (err) reject(err instanceof Error ? err : new Error(String(err)));
      else resolve({ body: Buffer.concat(chunks, total), byteLength: total });
    };

    const readable = stream as NodeJS.ReadableStream;

    const onData = (chunk: Buffer | string | Uint8Array) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === "string"
          ? Buffer.from(chunk)
          : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        finish(
          new TargetSafetyError(
            TargetSafetyErrorCode.TARGET_RESPONSE_TOO_LARGE,
            `Response exceeded maximum of ${maxBytes} bytes`,
            { maxBytes, received: total },
          ),
        );
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => finish();
    const onError = (err: Error) => finish(err);

    if (typeof (readable as AsyncIterable<unknown>)[Symbol.asyncIterator] === "function") {
      // Prefer async iteration when available
      void (async () => {
        try {
          for await (const chunk of readable as AsyncIterable<Buffer | string | Uint8Array>) {
            if (settled) break;
            onData(chunk);
            if (settled) break;
          }
          if (!settled) finish();
        } catch (e) {
          finish(e);
        }
      })();
      return;
    }

    readable.on("data", onData);
    readable.once("end", onEnd);
    readable.once("error", onError);
  });
}
