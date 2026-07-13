/**
 * Background payment worker: settlement reconciliation + settled-without-audit recovery.
 * Bounded interval, no unbounded lease renewal.
 */

import type { PaymentReconciliationService } from "./payment-reconciliation-service.js";
import type { SettledAuditRecoveryService } from "./settled-audit-recovery-service.js";

export type PaymentWorkerDeps = {
  reconciliation: PaymentReconciliationService;
  recovery: SettledAuditRecoveryService;
  log?: (msg: string, fields?: Record<string, unknown>) => void;
  /** Interval between sweeps (ms). Default 8s. */
  intervalMs?: number;
};

export class PaymentWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly intervalMs: number;

  constructor(private readonly deps: PaymentWorkerDeps) {
    this.intervalMs = deps.intervalMs ?? 8_000;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    if (typeof this.timer === "object" && "unref" in this.timer) {
      this.timer.unref();
    }
    // First tick after short delay so request path can finish
    setTimeout(() => void this.tick(), Math.min(2_000, this.intervalMs)).unref?.();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    // Wait for in-flight tick
    const deadline = Date.now() + 5_000;
    while (this.running && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.deps.reconciliation.sweepOnce();
      await this.deps.recovery.sweepOnce();
    } catch (error) {
      this.deps.log?.("payment_worker_tick_error", {
        // Never log secrets
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      });
    } finally {
      this.running = false;
    }
  }
}
