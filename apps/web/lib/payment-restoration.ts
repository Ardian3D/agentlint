/**
 * Safe client restoration after settlement_pending.
 * Stores only opaque requirementId + non-secret UI metadata.
 * Never stores PAYMENT-SIGNATURE, signed authorization, wallet signature,
 * raw payment payload, facilitator response, or API credentials.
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
  // Explicitly never include signature/auth fields.
  sessionStorage.setItem(PAYMENT_RESTORE_STORAGE_KEY, JSON.stringify(payload));
}

export function loadPaymentRestoreMeta(): PaymentRestoreMeta | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PAYMENT_RESTORE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PaymentRestoreMeta>;
    if (!parsed || typeof parsed !== "object") return null;
    if (!isValidStoredRequirementId(String(parsed.requirementId ?? ""))) return null;
    // Reject any accidental secret-bearing keys if present in older drafts.
    const forbidden = [
      "paymentSignature",
      "PAYMENT-SIGNATURE",
      "authorization",
      "signature",
      "walletSignature",
      "facilitator",
      "payload",
      "apiKey",
    ];
    for (const key of forbidden) {
      if (key in parsed) return null;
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

/**
 * Map server payment status + audit status to UI outcome after poll.
 */
export function mapPaymentStatusToUi(params: {
  paymentStatus: string;
  settlementPending: boolean;
  auditReady: boolean;
  publicHandle: string | null;
  auditStatus: string | null;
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
  clearPendingError: boolean;
  message: string | null;
} {
  if (params.settlementPending || params.paymentStatus === "settlement_pending") {
    return {
      uiState: "settlement_pending",
      navigateTo: null,
      clearPendingError: false,
      message: "Payment is still being confirmed. Do not pay again.",
    };
  }
  if (params.paymentStatus === "failed") {
    return {
      uiState: "failed",
      navigateTo: null,
      clearPendingError: true,
      message: "We couldn’t complete payment. No audit was started.",
    };
  }
  if (params.paymentStatus === "expired") {
    return {
      uiState: "expired",
      navigateTo: null,
      clearPendingError: true,
      message: "Payment requirement expired. Request a new challenge.",
    };
  }
  if (params.paymentStatus === "manual_review") {
    return {
      uiState: "manual_review",
      navigateTo: null,
      clearPendingError: true,
      message: "Payment needs manual review. Do not pay again.",
    };
  }
  if (params.paymentStatus === "settled") {
    if (params.publicHandle && params.auditStatus === "completed") {
      return {
        uiState: "completed",
        navigateTo: "report",
        clearPendingError: true,
        message: "Payment confirmed. Your report is ready.",
      };
    }
    if (params.publicHandle && params.auditReady) {
      return {
        uiState: "starting_audit",
        navigateTo: "audit",
        clearPendingError: true,
        message:
          params.auditStatus === "processing" || params.auditStatus === "pending"
            ? "Payment confirmed. Your audit is in progress."
            : "Payment confirmed. Your audit is starting.",
      };
    }
    return {
      uiState: "settled",
      navigateTo: null,
      clearPendingError: true,
      message: "Payment confirmed. Your audit is starting.",
    };
  }
  return {
    uiState: "settlement_pending",
    navigateTo: null,
    clearPendingError: false,
    message: "Payment is still being confirmed. Do not pay again.",
  };
}
