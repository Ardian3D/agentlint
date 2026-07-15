/**
 * Safe provider/request timing stages for operator measurement.
 * Never includes prompts, bodies, keys, or response text.
 */
export type ProviderRequestTiming = {
  /** Wall-clock ISO when complete() began. */
  requestStartedAt: string;
  /** ms from start until HTTP response headers received (fetch resolved). */
  headersReceivedMs: number | null;
  /**
   * ms from start until first body chunk when stream reader reports it.
   * Null when the adapter cannot observe first-byte separately (common for
   * non-streaming full-buffer paths).
   */
  firstBodyChunkMs: number | null;
  /** ms from start until full body read completed. */
  bodyCompleteMs: number | null;
  /** ms spent in envelope + content extraction after body complete. */
  parseDurationMs: number | null;
  /** ms spent in schema/finding validation (set by service). */
  validationDurationMs: number | null;
  /** ms from start until complete() returned or threw. */
  totalDurationMs: number | null;
  /** Failure stage label when known (safe enum-like string). */
  failureStage: string | null;
};

export function emptyTiming(startedAt = Date.now()): {
  startedAtMs: number;
  timing: ProviderRequestTiming;
} {
  return {
    startedAtMs: startedAt,
    timing: {
      requestStartedAt: new Date(startedAt).toISOString(),
      headersReceivedMs: null,
      firstBodyChunkMs: null,
      bodyCompleteMs: null,
      parseDurationMs: null,
      validationDurationMs: null,
      totalDurationMs: null,
      failureStage: null,
    },
  };
}

export function elapsedMs(startedAtMs: number, now = Date.now()): number {
  return Math.max(0, now - startedAtMs);
}
