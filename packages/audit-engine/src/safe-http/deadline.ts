import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";

/**
 * Hard wall-clock deadline for an entire safe-http request (including redirects).
 */
export class RequestDeadline {
  readonly startedAt: number;
  readonly deadlineAt: number;

  constructor(totalTimeoutMs: number, now: number = Date.now()) {
    if (totalTimeoutMs <= 0) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_TIMEOUT,
        "Total timeout must be positive",
      );
    }
    this.startedAt = now;
    this.deadlineAt = now + totalTimeoutMs;
  }

  /** Milliseconds remaining until hard deadline (never negative). */
  remainingMs(now: number = Date.now()): number {
    return Math.max(0, this.deadlineAt - now);
  }

  /** Throws TARGET_TIMEOUT if deadline already passed. */
  assertNotExpired(now: number = Date.now(), label = "operation"): void {
    if (now >= this.deadlineAt) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_TIMEOUT,
        `Total request deadline exceeded during ${label}`,
      );
    }
  }

  /**
   * Effective timeout for a phase: min(configured, remaining).
   * Throws if remaining is 0.
   */
  phaseTimeoutMs(configuredMs: number, now: number = Date.now(), label = "phase"): number {
    this.assertNotExpired(now, label);
    const remaining = this.remainingMs(now);
    const effective = Math.min(configuredMs, remaining);
    if (effective <= 0) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_TIMEOUT,
        `Total request deadline exceeded during ${label}`,
      );
    }
    return effective;
  }

  elapsedMs(now: number = Date.now()): number {
    return Math.max(0, now - this.startedAt);
  }
}
