/**
 * Safe client restoration after settlement_pending / settled handoff.
 * Stores only opaque requirementId + non-secret UI metadata.
 * Never stores PAYMENT-SIGNATURE, signed authorization, wallet signature,
 * raw payment payload, facilitator response, API credentials, audit UUID,
 * or publicHandle (always re-read from payment status).
 */

export const PAYMENT_RESTORE_STORAGE_KEY = "agentlint.payment.restore.v1";

export type PaymentRestoreMeta = {
  /** Opaque server requirement id only */
  requirementId: string;
  /** Non-secret UI mode */
  mode: "paid";
  /** Optional safe target display (host/path only) */
  targetDisplay?: string;
  /** ISO timestamp when restore was saved */
  savedAt: string;
};

export function isValidStoredRequirementId(id: string): boolean {
  return (
    typeof id === "string" && id.length >= 8 && id.length <= 128 && /^req_[A-Za-z0-9_-]+$/.test(id)
  );
}

export function savePaymentRestoreMeta(
  meta: Omit<PaymentRestoreMeta, "savedAt" | "mode"> & {
    mode?: "paid";
    targetDisplay?: string;
  },
): void {
  if (typeof sessionStorage === "undefined") return;
  if (!isValidStoredRequirementId(meta.requirementId)) return;
  const payload: PaymentRestoreMeta = {
    requirementId: meta.requirementId,
    mode: "paid",
    targetDisplay: meta.targetDisplay?.slice(0, 200),
    savedAt: new Date().toISOString(),
  };
  // Explicitly never include signature/auth/handle fields.
  sessionStorage.setItem(PAYMENT_RESTORE_STORAGE_KEY, JSON.stringify(payload));
}

export function loadPaymentRestoreMeta(): PaymentRestoreMeta | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PAYMENT_RESTORE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PaymentRestoreMeta> & Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    if (!isValidStoredRequirementId(String(parsed.requirementId ?? ""))) return null;
    // Reject any accidental secret-bearing or stale handle keys.
    const forbidden = [
      "paymentSignature",
      "PAYMENT-SIGNATURE",
      "authorization",
      "signature",
      "walletSignature",
      "facilitator",
      "payload",
      "apiKey",
      "publicHandle",
      "statusUrl",
      "reportUrl",
      "auditId",
      "intentId",
    ];
    for (const key of forbidden) {
      if (key in parsed) {
        // Drop stale blob that cached handles/secrets; force re-auth via requirementId-only is safer.
        // If only handle fields are present without secrets, strip by rewriting requirementId-only.
        if (
          key === "publicHandle" ||
          key === "statusUrl" ||
          key === "reportUrl" ||
          key === "auditId" ||
          key === "intentId"
        ) {
          // Continue — we only keep requirementId below.
          continue;
        }
        return null;
      }
    }
    return {
      requirementId: parsed.requirementId as string,
      mode: "paid",
      targetDisplay:
        typeof parsed.targetDisplay === "string" ? parsed.targetDisplay.slice(0, 200) : undefined,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearPaymentRestoreMeta(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(PAYMENT_RESTORE_STORAGE_KEY);
}

/** Bounded backoff for payment status polls (ms). */
export const PAYMENT_STATUS_POLL_INITIAL_MS = 1_500;
export const PAYMENT_STATUS_POLL_MAX_MS = 8_000;
export const PAYMENT_STATUS_POLL_MAX_ATTEMPTS = 40;

export function nextPaymentStatusPollDelay(attempt: number): number {
  const base = PAYMENT_STATUS_POLL_INITIAL_MS * Math.pow(1.35, Math.min(attempt, 8));
  return Math.min(PAYMENT_STATUS_POLL_MAX_MS, Math.round(base));
}

export function isTerminalPaymentStatus(paymentStatus: string): boolean {
  return (
    paymentStatus === "settled" ||
    paymentStatus === "failed" ||
    paymentStatus === "expired" ||
    paymentStatus === "manual_review"
  );
}

/** Payment UI states where the Pay CTA must never appear. */
export const PAYMENT_CTA_LOCKED_STATES = new Set([
  "preparing_challenge",
  "preparing",
  "awaiting_signature",
  "preparing_authorization",
  "verifying",
  "settling",
  "settlement_pending",
  "settled",
  "paid",
  "starting_audit",
  "audit_starting",
  "completed",
  "manual_review",
  "failed_after_submission",
  "payment_failed",
  "locked",
]);

export function shouldHidePaymentCta(payState: string, pollActive: boolean): boolean {
  if (pollActive) return true;
  return PAYMENT_CTA_LOCKED_STATES.has(payState);
}

/**
 * Map server payment status + audit status to UI outcome after poll.
 * Navigation targets are logical only — caller must resolve safe relative URLs
 * from server statusUrl/reportUrl (never invent handles).
 */
export function mapPaymentStatusToUi(params: {
  paymentStatus: string;
  settlementPending: boolean;
  auditReady: boolean;
  publicHandle: string | null;
  auditStatus: string | null;
  /** Optional product status alias from status DTO. */
  auditProductStatus?: string | null;
  reportUrl?: string | null;
}): {
  uiState:
    | "settlement_pending"
    | "settled"
    | "starting_audit"
    | "completed"
    | "failed"
    | "expired"
    | "manual_review";
  navigateTo: "audit" | "report" | null;
  /** Continue bounded polling (settled but audit not ready yet). */
  keepPolling: boolean;
  clearPendingError: boolean;
  message: string | null;
} {
  if (params.settlementPending || params.paymentStatus === "settlement_pending") {
    return {
      uiState: "settlement_pending",
      navigateTo: null,
      keepPolling: true,
      clearPendingError: false,
      message: "Payment is still being confirmed. Do not pay again.",
    };
  }
  if (params.paymentStatus === "failed") {
    return {
      uiState: "failed",
      navigateTo: null,
      keepPolling: false,
      clearPendingError: true,
      message: "We couldn’t complete payment. No audit was started.",
    };
  }
  if (params.paymentStatus === "expired") {
    return {
      uiState: "expired",
      navigateTo: null,
      keepPolling: false,
      clearPendingError: true,
      message: "Payment session expired. Start a new payment session when ready.",
    };
  }
  if (params.paymentStatus === "manual_review") {
    return {
      uiState: "manual_review",
      navigateTo: null,
      keepPolling: false,
      clearPendingError: true,
      message: "Payment needs manual review. Do not pay again.",
    };
  }
  if (params.paymentStatus === "settled") {
    const product = params.auditProductStatus ?? params.auditStatus ?? null;
    const ready = params.auditReady && Boolean(params.publicHandle);

    if (ready && product === "completed") {
      // Prefer report when reportUrl present; otherwise land on status page.
      return {
        uiState: "completed",
        navigateTo: params.reportUrl ? "report" : "audit",
        keepPolling: false,
        clearPendingError: true,
        message: params.reportUrl
          ? "Payment confirmed. Your report is ready."
          : "Payment confirmed. Your audit is complete.",
      };
    }

    if (ready) {
      return {
        uiState: "starting_audit",
        navigateTo: "audit",
        keepPolling: false,
        clearPendingError: true,
        message:
          product === "processing" || product === "pending" || product === "running"
            ? "Payment confirmed. Your audit is in progress."
            : "Payment confirmed. Your audit is starting.",
      };
    }

    // Settled but audit attachment not queryable yet — keep polling, no Pay CTA.
    return {
      uiState: "settled",
      navigateTo: null,
      keepPolling: true,
      clearPendingError: true,
      message: "Payment confirmed. Your audit is being prepared.",
    };
  }
  return {
    uiState: "settlement_pending",
    navigateTo: null,
    keepPolling: true,
    clearPendingError: false,
    message: "Payment is still being confirmed. Do not pay again.",
  };
}
