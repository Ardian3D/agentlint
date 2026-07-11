import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";

/**
 * Read a stream until maxBytes. Throws TARGET_RESPONSE_TOO_LARGE if exceeded.
 * Counts raw socket bytes as delivered to the application after transport decoding.
 */
export async function readBoundedBody(
  stream: AsyncIterable<Buffer | Uint8Array | string>,
  maxBytes: number,
  options: { bodyTimeoutMs: number } = { bodyTimeoutMs: 15_000 },
): Promise<{ body: Buffer; byteLength: number }> {
  const chunks: Buffer[] = [];
  let total = 0;

  const timeoutMs = options.bodyTimeoutMs;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
  }, timeoutMs);
  timer.unref?.();

  try {
    for await (const chunk of stream) {
      if (timedOut) {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_TIMEOUT,
          "Response body read timed out",
        );
      }
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : typeof chunk === "string"
          ? Buffer.from(chunk)
          : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_RESPONSE_TOO_LARGE,
          `Response exceeded maximum of ${maxBytes} bytes`,
          { maxBytes, received: total },
        );
      }
      chunks.push(buf);
    }
  } finally {
    clearTimeout(timer);
  }

  return { body: Buffer.concat(chunks, total), byteLength: total };
}
