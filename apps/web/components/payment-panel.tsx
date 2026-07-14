"use client";

/**
 * Paid audit payment panel — status + summary + single primary action.
 * Challenge creation is internal (on Pay click), never a user-facing step.
 * Never renders signed payloads or raw authorization.
 */

import type { PublicPaymentProofView } from "@agentlint/shared";
import Link from "next/link";
import { Badge } from "./ui/badge";
import { PrimaryButton, SecondaryButton } from "./ui/buttons";
import { PaymentProof } from "./payment-proof";
import { SAFE_PAYMENT_DISPLAY, payButtonLabelFromChallenge } from "../lib/safe-payment-display";

export type PaymentUiState =
  | "idle"
  | "preparing_challenge"
  | "challenge_ready"
  | "connecting_wallet"
  | "wrong_network"
  | "awaiting_signature"
  | "user_rejected"
  | "preparing_authorization"
  | "verifying"
  | "settlement_pending"
  | "settled"
  | "starting_audit"
  | "completed"
  | "expired"
  | "facilitator_unavailable"
  | "failed_before_submission"
  | "failed_after_submission"
  | "failed"
  | "manual_review"
  // legacy aliases mapped from older flow states
  | "payment_required"
  | "wallet_unsupported"
  | "preparing"
  | "settling"
  | "paid"
  | "rejected"
  | "payment_failed"
  | "audit_starting";

export type PaymentChallengeSummary = {
  networkLabel: string;
  assetSymbol: string;
  amountDisplay: string;
  recipientSummary: string;
  expiresAt: string;
  requirementId: string;
  testnet: true;
  /** CAIP-2 network id when available from accepts */
  networkCaip2?: string;
  /** Short target host/path for display only */
  targetDisplay?: string;
  protectedOperation?: string;
};

export type PaidCtaKind = "connect" | "switch" | "pay" | "busy" | "hidden";

const STATE_COPY: Record<string, string> = {
  idle: "Connect your wallet, switch to X Layer testnet if needed, then pay to start the audit.",
  preparing_challenge: "Preparing payment…",
  preparing: "Preparing payment…",
  challenge_ready: "Review the payment summary, then confirm in your wallet.",
  payment_required: "Review the payment summary, then confirm in your wallet.",
  connecting_wallet: "Connecting wallet…",
  wrong_network: "Switch to X Layer testnet (chain 1952) to continue.",
  wallet_unsupported: "No compatible browser wallet was detected.",
  awaiting_signature: "Confirm the payment in your wallet. AgentLint never asks for a seed phrase.",
  user_rejected: "Wallet signature was rejected. No payment was submitted.",
  rejected: "Wallet signature was rejected. No payment was submitted.",
  preparing_authorization: "Preparing payment authorization…",
  verifying: "Verifying payment authorization…",
  settling: "Settling payment on X Layer testnet…",
  settlement_pending: "Payment is still being confirmed. Do not pay again.",
  settled: "Payment confirmed. Your audit is starting.",
  paid: "Payment confirmed. Your audit is starting.",
  starting_audit: "Payment confirmed. Your audit is starting.",
  audit_starting: "Payment confirmed. Your audit is starting.",
  completed: "Payment confirmed. Your report is ready.",
  expired: "Payment session expired. Start a new payment session when ready.",
  facilitator_unavailable: "Payment facilitator is temporarily unavailable. Try again later.",
  failed_before_submission:
    "We couldn’t prepare the payment authorization. No payment was submitted.",
  failed_after_submission: "We couldn’t complete payment. No audit was started.",
  failed: "We couldn’t complete payment. No audit was started.",
  payment_failed: "We couldn’t complete payment. No audit was started.",
  manual_review: "Payment needs manual review. Do not pay again.",
};

const PROGRESS_STEPS = [
  { id: "prepare", label: "Preparing payment" },
  { id: "wallet", label: "Awaiting wallet approval" },
  { id: "authorization", label: "Preparing payment authorization" },
  { id: "verify", label: "Verifying payment" },
  { id: "settle", label: "Settling on X Layer" },
  { id: "audit", label: "Starting audit" },
] as const;

function progressIndex(state: PaymentUiState): number {
  switch (state) {
    case "preparing_challenge":
    case "preparing":
      return 0;
    case "challenge_ready":
    case "payment_required":
    case "connecting_wallet":
    case "wrong_network":
    case "wallet_unsupported":
    case "awaiting_signature":
    case "user_rejected":
    case "rejected":
      return 1;
    case "preparing_authorization":
    case "failed_before_submission":
      return 2;
    case "verifying":
      return 3;
    case "settling":
    case "settlement_pending":
      return 4;
    case "settled":
    case "paid":
    case "starting_audit":
    case "audit_starting":
    case "completed":
      return 5;
    default:
      return -1;
  }
}

function normalizeState(state: PaymentUiState): PaymentUiState {
  if (state === "payment_required") return "challenge_ready";
  if (state === "preparing") return "preparing_challenge";
  if (state === "payment_failed") return "failed_after_submission";
  if (state === "failed") return "failed_after_submission";
  if (state === "rejected") return "user_rejected";
  if (state === "audit_starting" || state === "paid") return "starting_audit";
  if (state === "wallet_unsupported") return "wrong_network";
  return state;
}

// Note: raw PAYMENT-SIGNATURE / authorization payloads are never rendered here.

export function PaymentPanel(props: {
  state: PaymentUiState;
  challenge?: PaymentChallengeSummary | null;
  /** Pre-challenge safe summary fields (network/asset/amount display). */
  preview?: {
    targetDisplay?: string;
    amountDisplay?: string;
    assetSymbol?: string;
    networkLabel?: string;
  } | null;
  error?: string | null;
  /** Override status copy (e.g. server-authoritative settled messages). */
  statusMessage?: string | null;
  formReady?: boolean;
  busy?: boolean;
  /** Single primary CTA kind. */
  primaryKind: PaidCtaKind;
  primaryLabel: string;
  primaryEnabled: boolean;
  onPrimaryAction?: () => void;
  /**
   * Safe client payment-session reset (clears key/challenge only).
   * Never reuses a stale Idempotency-Key. Does not open wallet or POST payment.
   */
  onResetSession?: () => void;
  /** Label for reset action (default: Start a new payment session). */
  resetSessionLabel?: string | null;
  /** When true, show reset instead of generic "Try payment again". */
  showResetSession?: boolean;
  /** GET-only status retry after settled + delayed audit prep. */
  onRetryStatusCheck?: () => void;
  /** Settled-only safe proof with server-built explorer URL. */
  paymentProof?: PublicPaymentProofView | null;
  /** Safe relative product path for audit status (server-provided). */
  statusHref?: string | null;
  /** Safe relative product path for report (server-provided). */
  reportHref?: string | null;
}) {
  const {
    state: rawState,
    challenge,
    preview,
    error,
    statusMessage,
    formReady = false,
    busy = false,
    primaryKind,
    primaryLabel,
    primaryEnabled,
    onPrimaryAction,
    onResetSession,
    resetSessionLabel = null,
    showResetSession = false,
    onRetryStatusCheck,
    paymentProof = null,
    statusHref = null,
    reportHref = null,
  } = props;

  const state = normalizeState(rawState);
  const step = progressIndex(rawState);
  const statusText = statusMessage?.trim() || STATE_COPY[state] || STATE_COPY.idle;

  const isPendingWarning = state === "settlement_pending";
  const showErrorBox = Boolean(error) && !isPendingWarning;

  const ASYNC_STATES: readonly PaymentUiState[] = [
    "preparing_challenge",
    "preparing",
    "connecting_wallet",
    "awaiting_signature",
    "preparing_authorization",
    "verifying",
    "settling",
    "settlement_pending",
    "starting_audit",
    "audit_starting",
  ];
  const terminalBusy = busy || ASYNC_STATES.includes(state);

  // Never show generic "Try payment again" — it reuses stale Idempotency-Key UX.
  // Safe reset is explicit "Start a new payment session" only for unsubmitted sessions.
  const showSessionReset = Boolean(showResetSession && onResetSession) && !terminalBusy;

  const summaryAmount =
    challenge?.amountDisplay ?? preview?.amountDisplay ?? SAFE_PAYMENT_DISPLAY.amountDisplay;
  const summaryAsset =
    challenge?.assetSymbol ?? preview?.assetSymbol ?? SAFE_PAYMENT_DISPLAY.assetSymbol;
  const summaryNetwork =
    challenge?.networkLabel ?? preview?.networkLabel ?? SAFE_PAYMENT_DISPLAY.networkLabel;
  const summaryTarget = challenge?.targetDisplay ?? preview?.targetDisplay;
  const showSummary = true;

  const resolvedPrimaryLabel =
    primaryKind === "pay"
      ? primaryLabel || payButtonLabelFromChallenge(challenge?.amountDisplay ?? summaryAmount)
      : primaryLabel;

  return (
    <section
      className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-5 shadow-[var(--al-shadow-xs)] sm:p-6"
      aria-labelledby="payment-panel-title"
      data-testid="payment-panel"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2
          id="payment-panel-title"
          className="text-sm font-semibold tracking-tight text-[var(--al-color-charcoal)]"
        >
          Payment
        </h2>
        <span data-testid="testnet-badge">
          <Badge variant="warning">TESTNET</Badge>
        </span>
        <span>
          <Badge variant="muted">X Layer testnet</Badge>
        </span>
      </div>

      <p
        className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]"
        data-testid="payment-status-text"
        aria-live="polite"
        aria-atomic="true"
      >
        {statusText}
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
        Faucet test assets have no real monetary value. Never enter a seed phrase or private key.
      </p>

      {step >= 0 ? (
        <ol className="mt-4 space-y-2" data-testid="payment-progress" aria-label="Payment progress">
          {PROGRESS_STEPS.map((s, i) => {
            const done = i < step;
            const current = i === step;
            return (
              <li
                key={s.id}
                className="flex items-start gap-2 text-xs leading-5"
                aria-current={current ? "step" : undefined}
              >
                <span
                  className={[
                    "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                    done || current
                      ? "bg-[var(--al-color-lime)] text-[var(--al-color-charcoal)]"
                      : "bg-[var(--al-color-surface-muted)] text-[var(--al-color-charcoal-muted)]",
                  ].join(" ")}
                  aria-hidden="true"
                >
                  {done ? "✓" : i + 1}
                </span>
                <span
                  className={
                    current
                      ? "font-semibold text-[var(--al-color-charcoal)]"
                      : "text-[var(--al-color-charcoal-muted)]"
                  }
                >
                  {s.label}
                  {current ? " (current)" : done ? " (done)" : ""}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}

      {showSummary ? (
        <dl
          className="mt-4 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(6rem,auto)_1fr]"
          data-testid="payment-challenge-summary"
        >
          <dt className="text-[var(--al-color-charcoal-muted)]">Network</dt>
          <dd className="m-0 min-w-0 break-words font-medium text-[var(--al-color-charcoal)]">
            {summaryNetwork}
            {challenge?.networkCaip2 ? (
              <span className="mt-0.5 block text-xs font-normal text-[var(--al-color-charcoal-muted)]">
                {challenge.networkCaip2}
              </span>
            ) : (
              <span className="mt-0.5 block text-xs font-normal text-[var(--al-color-charcoal-muted)]">
                {SAFE_PAYMENT_DISPLAY.networkCaip2}
              </span>
            )}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Asset</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">{summaryAsset}</dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Amount</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">{summaryAmount}</dd>
          {challenge?.recipientSummary ? (
            <>
              <dt className="text-[var(--al-color-charcoal-muted)]">Recipient</dt>
              <dd className="m-0 min-w-0 break-all font-medium text-[var(--al-color-charcoal)]">
                {challenge.recipientSummary}
              </dd>
            </>
          ) : null}
          {summaryTarget ? (
            <>
              <dt className="text-[var(--al-color-charcoal-muted)]">Target</dt>
              <dd className="m-0 min-w-0 break-all font-medium text-[var(--al-color-charcoal)]">
                {summaryTarget}
              </dd>
            </>
          ) : null}
          {challenge?.expiresAt ? (
            <>
              <dt className="text-[var(--al-color-charcoal-muted)]">Expires</dt>
              <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
                {new Date(challenge.expiresAt).toLocaleString()}
              </dd>
            </>
          ) : null}
          <dt className="text-[var(--al-color-charcoal-muted)]">Operation</dt>
          <dd className="m-0 break-all font-medium text-[var(--al-color-charcoal)]">
            {challenge?.protectedOperation ?? SAFE_PAYMENT_DISPLAY.protectedOperation}
          </dd>
        </dl>
      ) : null}

      {paymentProof &&
      (state === "settled" ||
        state === "starting_audit" ||
        state === "completed" ||
        state === "paid") ? (
        <PaymentProof proof={paymentProof} variant="success" />
      ) : null}

      {isPendingWarning ? (
        <p
          className="mt-3 rounded-[var(--al-radius-md)] border border-[var(--al-color-warning-border,var(--al-color-border))] bg-[var(--al-color-warning-bg,var(--al-color-surface-muted))] px-3 py-2 text-sm text-[var(--al-color-charcoal)]"
          role="status"
          data-testid="payment-panel-pending"
        >
          {error || STATE_COPY.settlement_pending}
        </p>
      ) : null}

      {showErrorBox ? (
        <p
          className="mt-3 rounded-[var(--al-radius-md)] border border-[var(--al-color-danger-border)] bg-[var(--al-color-danger-bg)] px-3 py-2 text-sm text-[var(--al-color-danger)]"
          role="alert"
          data-testid="payment-panel-error"
        >
          {error}
        </p>
      ) : null}

      {!formReady && primaryKind === "pay" ? (
        <p
          className="mt-3 text-xs leading-5 text-[var(--al-color-charcoal-muted)]"
          data-testid="payment-form-gate"
        >
          Enter a valid public target URL and confirm consent to enable payment.
        </p>
      ) : null}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {primaryKind !== "hidden" ? (
          <PrimaryButton
            type="button"
            onClick={onPrimaryAction}
            disabled={!primaryEnabled || terminalBusy}
            data-testid={
              primaryKind === "connect"
                ? "paid-connect-wallet"
                : primaryKind === "switch"
                  ? "paid-switch-network"
                  : primaryKind === "busy"
                    ? "paid-primary-busy"
                    : "paid-primary-pay"
            }
            className="w-full sm:w-auto"
          >
            {resolvedPrimaryLabel}
          </PrimaryButton>
        ) : null}

        {statusHref &&
        (state === "settled" ||
          state === "starting_audit" ||
          state === "completed" ||
          state === "paid") ? (
          <Link
            href={statusHref}
            className="inline-flex items-center justify-center rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] px-4 py-2 text-sm font-semibold text-[var(--al-color-charcoal)] hover:bg-[var(--al-color-surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-dark)] w-full sm:w-auto"
            data-testid="paid-view-audit-status"
          >
            View audit status
          </Link>
        ) : null}

        {reportHref && (state === "completed" || state === "starting_audit") ? (
          <Link
            href={reportHref}
            className="inline-flex items-center justify-center rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] px-4 py-2 text-sm font-semibold text-[var(--al-color-charcoal)] hover:bg-[var(--al-color-surface-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-dark)] w-full sm:w-auto"
            data-testid="paid-view-report"
          >
            View report
          </Link>
        ) : null}

        {onRetryStatusCheck &&
        (state === "settled" || state === "starting_audit") &&
        !statusHref ? (
          <SecondaryButton
            type="button"
            onClick={onRetryStatusCheck}
            data-testid="paid-retry-status-check"
            className="w-full sm:w-auto"
          >
            Retry status check
          </SecondaryButton>
        ) : null}

        {showSessionReset ? (
          <SecondaryButton
            type="button"
            onClick={onResetSession}
            disabled={terminalBusy}
            data-testid="paid-reset-session"
            className="w-full sm:w-auto"
          >
            {resetSessionLabel?.trim() || "Start a new payment session"}
          </SecondaryButton>
        ) : null}
      </div>
    </section>
  );
}
