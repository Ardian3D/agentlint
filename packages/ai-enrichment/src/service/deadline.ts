import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "../provider/errors.js";

/**
 * Absolute wall-clock budget for one enrichment run.
 * Retries must not reset this deadline.
 */
export class EnrichmentDeadline {
  readonly startedAtMs: number;
  readonly totalMs: number;

  constructor(
    totalMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {
    if (!Number.isFinite(totalMs) || totalMs <= 0) {
      throw new AiProviderError(AiErrorCode.AI_CONFIG_INVALID, "total deadline must be positive", {
        retryable: false,
      });
    }
    this.totalMs = totalMs;
    this.startedAtMs = this.now();
  }

  remainingMs(): number {
    return Math.max(0, this.totalMs - (this.now() - this.startedAtMs));
  }

  isExpired(): boolean {
    return this.remainingMs() <= 0;
  }

  assertNotExpired(message = "Enrichment total deadline exceeded"): void {
    if (this.isExpired()) {
      throw new AiProviderError(AiErrorCode.AI_TIMEOUT, message, { retryable: false });
    }
  }

  /**
   * Effective per-attempt provider timeout: min(configured, remaining).
   * Returns 0 when no time remains.
   */
  providerTimeoutMs(configuredTimeoutMs: number): number {
    return Math.min(Math.max(0, configuredTimeoutMs), this.remainingMs());
  }
}

/**
 * Abortable sleep that ends early when the deadline expires or signal aborts.
 * Resolves when the delay completes; throws AI_TIMEOUT if deadline/signal wins.
 */
export async function sleepUntil(
  ms: number,
  options: {
    deadline: EnrichmentDeadline;
    signal?: AbortSignal;
    sleepImpl?: (ms: number, signal?: AbortSignal) => Promise<void>;
  },
): Promise<void> {
  const remaining = options.deadline.remainingMs();
  if (remaining <= 0) {
    throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment total deadline exceeded", {
      retryable: false,
    });
  }
  if (options.signal?.aborted) {
    throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment aborted", {
      retryable: false,
    });
  }

  // Zero delay is a no-op as long as the absolute deadline still has remaining time.
  const waitMs = Math.min(Math.max(0, ms), remaining);
  if (waitMs === 0) {
    options.deadline.assertNotExpired();
    return;
  }

  const sleepImpl =
    options.sleepImpl ??
    ((delay: number, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }, delay);
        const onAbort = () => {
          clearTimeout(timer);
          reject(
            new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment aborted during retry delay", {
              retryable: false,
            }),
          );
        };
        if (signal) {
          if (signal.aborted) {
            clearTimeout(timer);
            onAbort();
            return;
          }
          signal.addEventListener("abort", onAbort, { once: true });
        }
      }));

  // Race sleep against remaining deadline so delay cannot overrun the budget.
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onOuterAbort, { once: true });

  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      sleepImpl(waitMs, controller.signal),
      new Promise<void>((_, reject) => {
        deadlineTimer = setTimeout(
          () => {
            controller.abort();
            reject(
              new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment total deadline exceeded", {
                retryable: false,
              }),
            );
          },
          Math.max(1, options.deadline.remainingMs()),
        );
      }),
    ]);
  } finally {
    if (deadlineTimer) clearTimeout(deadlineTimer);
    options.signal?.removeEventListener("abort", onOuterAbort);
  }

  options.deadline.assertNotExpired();
}
