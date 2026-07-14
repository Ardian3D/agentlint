/**
 * Settlement reconciliation for settlement_pending intents.
 * Uses official getSettleStatus(txHash) when available.
 * Never invents success. Never re-calls settle. Never public markPaid.
 */

import { randomBytes } from "node:crypto";
import {
  PaymentIntentRepository,
  type DatabaseClient,
  type PaymentIntentRecord,
} from "@agentlint/database";
import type { FacilitatorAdapter } from "../x402/facilitator-adapter.js";
import { PaymentError } from "../contracts/errors.js";

export const RECONCILE_LEASE_MS = 45_000;
export const RECONCILE_MIN_AGE_MS = 5_000;
export const RECONCILE_MAX_ATTEMPTS = 12;
export const RECONCILE_BATCH_DEFAULT = 10;
/** After max attempts without terminal status → manual_review (no false success). */
export const RECONCILE_NO_TX_MAX_ATTEMPTS = 6;

export type PaymentReconciliationDeps = {
  db: DatabaseClient;
  facilitator: FacilitatorAdapter;
  log?: (msg: string, fields?: Record<string, unknown>) => void;
  leaseMs?: number;
  minAgeMs?: number;
  maxAttempts?: number;
  batchSize?: number;
};

export type ReconcileSweepResult = {
  examined: number;
  claimed: number;
  settled: number;
  failed: number;
  stillPending: number;
  manualReview: number;
  errors: number;
};

export class PaymentReconciliationService {
  private readonly intents: PaymentIntentRepository;
  private readonly leaseMs: number;
  private readonly minAgeMs: number;
  private readonly maxAttempts: number;
  private readonly batchSize: number;

  constructor(private readonly deps: PaymentReconciliationDeps) {
    this.intents = new PaymentIntentRepository(deps.db.db);
    this.leaseMs = deps.leaseMs ?? RECONCILE_LEASE_MS;
    this.minAgeMs = deps.minAgeMs ?? RECONCILE_MIN_AGE_MS;
    this.maxAttempts = deps.maxAttempts ?? RECONCILE_MAX_ATTEMPTS;
    this.batchSize = deps.batchSize ?? RECONCILE_BATCH_DEFAULT;
  }

  async sweepOnce(): Promise<ReconcileSweepResult> {
    const result: ReconcileSweepResult = {
      examined: 0,
      claimed: 0,
      settled: 0,
      failed: 0,
      stillPending: 0,
      manualReview: 0,
      errors: 0,
    };

    const candidates = await this.intents.listSettlementPendingForReconcile({
      limit: this.batchSize,
      minAgeMs: this.minAgeMs,
      maxAttempts: this.maxAttempts,
    });
    result.examined = candidates.length;

    for (const row of candidates) {
      try {
        const outcome = await this.reconcileOne(row);
        if (outcome === "claimed_skip") continue;
        result.claimed += 1;
        if (outcome === "settled") result.settled += 1;
        else if (outcome === "failed") result.failed += 1;
        else if (outcome === "manual_review") result.manualReview += 1;
        else if (outcome === "pending") result.stillPending += 1;
      } catch {
        result.errors += 1;
      }
    }

    this.deps.log?.("payment_reconcile_sweep", {
      examined: result.examined,
      settled: result.settled,
      failed: result.failed,
      stillPending: result.stillPending,
      manualReview: result.manualReview,
      errors: result.errors,
    });

    return result;
  }

  async reconcileOne(
    row: PaymentIntentRecord,
  ): Promise<"settled" | "failed" | "pending" | "manual_review" | "claimed_skip"> {
    if (row.status !== "settlement_pending") return "claimed_skip";

    const token = `rec_${randomBytes(12).toString("base64url")}`;
    const claimed = await this.intents.claimOwnership({
      id: row.id,
      phase: "reconcile",
      token,
      leaseMs: this.leaseMs,
      allowedStatuses: ["settlement_pending"],
    });
    if (!claimed) return "claimed_skip";

    const attempts = claimed.reconcileAttempts;
    const txHash = claimed.settlementTxHash;

    try {
      if (!txHash) {
        // No tx hash: cannot invent success. Bounded retries → manual_review.
        if (attempts + 1 >= RECONCILE_NO_TX_MAX_ATTEMPTS) {
          await this.intents.casUpdateStatus({
            id: claimed.id,
            fromStatus: "settlement_pending",
            toStatus: "manual_review",
            safeErrorCode: "PAYMENT_MANUAL_REVIEW",
            expectedOwnerToken: token,
            clearOwner: true,
            incrementReconcileAttempts: true,
            setLastReconcileAt: true,
          });
          return "manual_review";
        }
        await this.intents.casUpdateStatus({
          id: claimed.id,
          fromStatus: "settlement_pending",
          toStatus: "settlement_pending",
          expectedOwnerToken: token,
          clearOwner: true,
          incrementReconcileAttempts: true,
          setLastReconcileAt: true,
        });
        return "pending";
      }

      // Network I/O outside claim update — claim lease covers the window.
      let statusResult;
      try {
        statusResult = await this.deps.facilitator.getSettleStatus(txHash);
      } catch (error) {
        // Provider down — retryable, stay pending
        await this.intents.casUpdateStatus({
          id: claimed.id,
          fromStatus: "settlement_pending",
          toStatus: "settlement_pending",
          expectedOwnerToken: token,
          clearOwner: true,
          incrementReconcileAttempts: true,
          setLastReconcileAt: true,
        });
        if (error instanceof PaymentError) {
          return "pending";
        }
        return "pending";
      }

      if (
        statusResult.status === "success" ||
        (statusResult.success && statusResult.status !== "failed")
      ) {
        const settled = await this.intents.casUpdateStatus({
          id: claimed.id,
          fromStatus: "settlement_pending",
          toStatus: "settled",
          settlementTxHash: statusResult.txHash ?? txHash,
          // Terminal success clears transient PAYMENT_SETTLEMENT_PENDING.
          safeErrorCode: null,
          expectedOwnerToken: token,
          clearOwner: true,
          incrementReconcileAttempts: true,
          setLastReconcileAt: true,
        });
        return settled ? "settled" : "pending";
      }

      if (statusResult.status === "failed") {
        await this.intents.casUpdateStatus({
          id: claimed.id,
          fromStatus: "settlement_pending",
          toStatus: "failed",
          safeErrorCode: "PAYMENT_SETTLEMENT_FAILED",
          expectedOwnerToken: token,
          clearOwner: true,
          incrementReconcileAttempts: true,
          setLastReconcileAt: true,
        });
        return "failed";
      }

      // still pending / unknown
      if (attempts + 1 >= this.maxAttempts) {
        await this.intents.casUpdateStatus({
          id: claimed.id,
          fromStatus: "settlement_pending",
          toStatus: "manual_review",
          safeErrorCode: "PAYMENT_MANUAL_REVIEW",
          expectedOwnerToken: token,
          clearOwner: true,
          incrementReconcileAttempts: true,
          setLastReconcileAt: true,
        });
        return "manual_review";
      }

      await this.intents.casUpdateStatus({
        id: claimed.id,
        fromStatus: "settlement_pending",
        toStatus: "settlement_pending",
        expectedOwnerToken: token,
        clearOwner: true,
        incrementReconcileAttempts: true,
        setLastReconcileAt: true,
      });
      return "pending";
    } catch {
      await this.intents.releaseOwnership({ id: claimed.id, token }).catch(() => null);
      throw new Error("reconcile_failed");
    }
  }
}
