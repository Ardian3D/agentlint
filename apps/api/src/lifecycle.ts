/**
 * Process lifecycle for production packaging (Phase 9-B).
 * Tracks readiness for probes and coordinates graceful shutdown.
 */

export type LifecycleState = "starting" | "running" | "draining" | "stopped";

export class ProcessLifecycle {
  private state: LifecycleState = "starting";
  private shutdownPromise: Promise<void> | null = null;

  getState(): LifecycleState {
    return this.state;
  }

  /** True when the process may receive traffic and claim work. */
  isReady(): boolean {
    return this.state === "running";
  }

  /** Mark HTTP server listening and workers (if any) started. */
  markRunning(): void {
    if (this.state === "starting") {
      this.state = "running";
    }
  }

  /**
   * Begin drain: readiness becomes false; idempotent for duplicate signals.
   * Returns true if this call initiated shutdown, false if already draining/stopped.
   */
  beginDrain(): boolean {
    if (this.state === "draining" || this.state === "stopped") {
      return false;
    }
    this.state = "draining";
    return true;
  }

  markStopped(): void {
    this.state = "stopped";
  }

  /**
   * Run shutdown body once. Concurrent callers await the same promise.
   */
  async runOnce(fn: () => Promise<void>): Promise<void> {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }
    this.beginDrain();
    this.shutdownPromise = (async () => {
      try {
        await fn();
      } finally {
        this.markStopped();
      }
    })();
    return this.shutdownPromise;
  }
}

/**
 * Parse START_WORKERS env for production packaging.
 * Default true (co-located workers with API).
 * Set false only when a dedicated worker topology is used.
 */
export function parseStartWorkers(
  source: NodeJS.ProcessEnv = process.env,
  fallback = true,
): boolean {
  const raw = source.START_WORKERS;
  if (raw === undefined || raw === "") return fallback;
  const normalized = raw.trim().toLowerCase();
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  return fallback;
}
