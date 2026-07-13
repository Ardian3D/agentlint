import type { PaymentIntentStatus } from "./types.js";

const TRANSITIONS: Record<PaymentIntentStatus, readonly PaymentIntentStatus[]> = {
  required: ["verification_pending", "expired", "failed"],
  verification_pending: ["verified", "failed", "expired", "required"],
  verified: ["settlement_pending", "failed"],
  settlement_pending: ["settled", "failed", "settlement_pending", "manual_review"],
  settled: [],
  failed: [],
  expired: [],
  manual_review: [],
};

export function canTransitionPaymentIntent(
  from: PaymentIntentStatus,
  to: PaymentIntentStatus,
): boolean {
  if (from === to && from === "settlement_pending") return true;
  return TRANSITIONS[from].includes(to);
}

export function assertPaymentIntentTransition(
  from: PaymentIntentStatus,
  to: PaymentIntentStatus,
): void {
  if (!canTransitionPaymentIntent(from, to)) {
    throw new Error(`Invalid payment intent transition: ${from} → ${to}`);
  }
}

/** Only settled unlocks the paid protected resource. */
export function unlocksPaidResource(status: PaymentIntentStatus): boolean {
  return status === "settled";
}

export function isTerminalPaymentIntentStatus(status: PaymentIntentStatus): boolean {
  return (
    status === "settled" ||
    status === "failed" ||
    status === "expired" ||
    status === "manual_review"
  );
}
