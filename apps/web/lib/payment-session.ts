/**
 * Client payment-session lifecycle for paid ASP flow.
 *
 * One session = one Idempotency-Key + one canonical request body snapshot.
 * Server idempotency rules are unchanged; this only prevents the browser from
 * reusing a key after the form/target diverges from the bound snapshot.
 *
 * Never stores PAYMENT-SIGNATURE, authorization, or facilitator payloads.
 */

import type { CreateAuditRequest } from "./api-client";
import { validateTargetUrlClient } from "./validate-url";
import type { AuditFormValues } from "./audit-form-values";

/** Safe client-side payment session (no secrets). */
export type PaymentSession = {
  /** Client-generated Idempotency-Key for this operation only. */
  idempotencyKey: string;
  /** Canonical JSON body used for challenge + signed submit. */
  canonicalBody: CreateAuditRequest;
  /** Stable fingerprint of canonicalBody (for equality checks). */
  bodyFingerprint: string;
  /** Opaque server requirement id once a challenge exists (optional). */
  requirementId: string | null;
  /** True once wallet authorization / payment header was submitted. */
  signatureSubmitted: boolean;
};

export type BuildCanonicalBodyResult =
  | { ok: true; body: CreateAuditRequest; fingerprint: string; normalizedTarget: string }
  | { ok: false; message: string };

/**
 * Single canonical request-body builder for all paid POSTs.
 * Empty optional strings become omitted fields (undefined).
 * targetUrl is client-normalized the same way free/paid validation uses.
 */
export function buildCanonicalPaidBody(values: AuditFormValues): BuildCanonicalBodyResult {
  const validation = validateTargetUrlClient(values.targetUrl);
  if (!validation.ok) {
    return { ok: false, message: validation.message };
  }
  if (!values.consent) {
    return {
      ok: false,
      message: "Confirm that the target is public and you are authorized to audit it.",
    };
  }

  const serviceName = values.serviceName.trim();
  const serviceDescription = values.serviceDescription.trim();

  const body: CreateAuditRequest = {
    targetUrl: validation.normalized,
    reportVisibility: "unlisted",
  };
  if (serviceName) body.serviceName = serviceName;
  if (serviceDescription) body.serviceDescription = serviceDescription;

  return {
    ok: true,
    body,
    fingerprint: fingerprintPaidBody(body),
    normalizedTarget: validation.normalized,
  };
}

/** Deterministic fingerprint of the paid request body (no secrets). */
export function fingerprintPaidBody(body: CreateAuditRequest): string {
  const parts = [
    body.targetUrl,
    body.serviceName ?? "",
    body.serviceDescription ?? "",
    body.reportVisibility ?? "unlisted",
  ];
  return parts.join("\u0001");
}

export function generatePaymentIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `paid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createPaymentSession(params: {
  idempotencyKey: string;
  body: CreateAuditRequest;
  requirementId?: string | null;
  signatureSubmitted?: boolean;
}): PaymentSession {
  return {
    idempotencyKey: params.idempotencyKey,
    canonicalBody: { ...params.body },
    bodyFingerprint: fingerprintPaidBody(params.body),
    requirementId: params.requirementId ?? null,
    signatureSubmitted: Boolean(params.signatureSubmitted),
  };
}

/**
 * Whether the current form still matches the session's bound snapshot.
 * Returns true when there is no session (nothing to invalidate).
 */
export function sessionMatchesForm(
  session: PaymentSession | null,
  values: AuditFormValues,
): boolean {
  if (!session) return true;
  const built = buildCanonicalPaidBody(values);
  if (!built.ok) return false;
  return built.fingerprint === session.bodyFingerprint;
}

/** Form changed after challenge but before signature — session is obsolete. */
export function isSessionObsolete(
  session: PaymentSession | null,
  values: AuditFormValues,
): boolean {
  if (!session) return false;
  if (session.signatureSubmitted) return false;
  return !sessionMatchesForm(session, values);
}

/** States where payment-bound form fields must be locked. */
export function isPaymentFormLocked(params: {
  signatureSubmitted: boolean;
  pollActive: boolean;
  payState: string;
}): boolean {
  if (params.signatureSubmitted || params.pollActive) return true;
  const locked = new Set([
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
  return locked.has(params.payState);
}

/**
 * UI secondary action after a client-side session problem (not pending/settled).
 */
export type PaymentSessionAction =
  | { kind: "none" }
  | { kind: "reset_session"; label: string; message: string }
  | { kind: "restore_only"; message: string };

export function resolvePaymentSessionAction(params: {
  payState: string;
  pollActive: boolean;
  sessionObsolete: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
}): PaymentSessionAction {
  if (params.pollActive) {
    return {
      kind: "restore_only",
      message: "Payment is being processed for these audit details.",
    };
  }

  const postSubmit = new Set([
    "verifying",
    "settling",
    "settlement_pending",
    "settled",
    "paid",
    "starting_audit",
    "audit_starting",
    "completed",
    "manual_review",
  ]);
  if (postSubmit.has(params.payState)) {
    return {
      kind: "restore_only",
      message: "Payment is being processed for these audit details.",
    };
  }

  const code = params.errorCode ?? "";
  const msg = (params.errorMessage ?? "").toLowerCase();
  const idempotencyConflict =
    code === "IDEMPOTENCY_CONFLICT" ||
    msg.includes("idempotency key was reused") ||
    msg.includes("different request");

  if (params.sessionObsolete || idempotencyConflict) {
    return {
      kind: "reset_session",
      label: "Start a new payment session",
      message:
        "Your audit details changed after the payment session started. Start a new payment session when ready.",
    };
  }

  // Safe to reset client session (no signature submitted for this path).
  const preSubmitReset = new Set([
    "expired",
    "failed_before_submission",
    "user_rejected",
    "rejected",
    "facilitator_unavailable",
    "challenge_ready",
    "payment_required",
  ]);
  if (preSubmitReset.has(params.payState)) {
    return {
      kind: "reset_session",
      label: "Start a new payment session",
      message:
        params.payState === "expired"
          ? "Payment session expired. Start a new payment session when ready."
          : params.payState === "failed_before_submission"
            ? "We couldn’t prepare the payment authorization. No payment was submitted."
            : "Start a new payment session when ready.",
    };
  }

  // failed_after_submission without idempotency conflict: uncertain — do not offer Pay/reset
  // that could double-charge; prefer status restore if requirement exists.
  if (params.payState === "failed_after_submission" || params.payState === "payment_failed") {
    return {
      kind: "none",
    };
  }

  return { kind: "none" };
}

/** Copy when form diverges from bound challenge before signing. */
export const SESSION_OBSOLETE_MESSAGE =
  "Audit details changed. Start a new payment session when ready.";

export const SESSION_LOCKED_MESSAGE = "Payment is being processed for these audit details.";

export const IDEMPOTENCY_STALE_MESSAGE =
  "Your audit details changed after the payment session started.";
