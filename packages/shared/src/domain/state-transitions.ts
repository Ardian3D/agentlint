import type { AiEnrichmentStatus, AuditStatus, PaymentStatus } from "./enums.js";

/**
 * Allowed audit status transitions (MVP).
 * Recovery paths (e.g. failed → pending) are intentionally omitted.
 */
const AUDIT_TRANSITIONS: Record<AuditStatus, readonly AuditStatus[]> = {
  pending: ["running", "rejected"],
  running: ["completed", "failed", "timed_out"],
  completed: [],
  failed: [],
  rejected: [],
  timed_out: [],
};

const PAYMENT_TRANSITIONS: Record<PaymentStatus, readonly PaymentStatus[]> = {
  pending: ["verified", "failed", "not_required"],
  verified: ["settled", "refunded", "failed"],
  settled: ["refunded"],
  failed: [],
  not_required: [],
  refunded: [],
};

/**
 * MVP lifecycle. DB enum has no `running` — `pending` means claimed/in-progress.
 * `failed → pending` and `skipped → pending` only for explicit force-retry (service-enforced).
 */
const AI_TRANSITIONS: Record<AiEnrichmentStatus, readonly AiEnrichmentStatus[]> = {
  pending: ["completed", "failed", "skipped"],
  completed: [],
  failed: ["pending"],
  skipped: ["pending"],
};

export function canTransitionAuditStatus(from: AuditStatus, to: AuditStatus): boolean {
  return AUDIT_TRANSITIONS[from].includes(to);
}

export function assertAuditStatusTransition(from: AuditStatus, to: AuditStatus): void {
  if (!canTransitionAuditStatus(from, to)) {
    throw new Error(`Invalid audit status transition: ${from} → ${to}`);
  }
}

export function canTransitionPaymentStatus(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[from].includes(to);
}

export function canTransitionAiEnrichmentStatus(
  from: AiEnrichmentStatus,
  to: AiEnrichmentStatus,
): boolean {
  return AI_TRANSITIONS[from].includes(to);
}

export function listAllowedAuditTransitions(from: AuditStatus): readonly AuditStatus[] {
  return AUDIT_TRANSITIONS[from];
}
