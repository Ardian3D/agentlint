"use client";

/**
 * Paid audit payment panel — status + challenge summary + actions.
 * Errors render inside this panel (no standalone persistent failure card).
 * Never renders signed payloads or raw authorization.
 */

import { Badge } from "./ui/badge";
import { PrimaryButton, SecondaryButton } from "./ui/buttons";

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

const STATE_COPY: Record<string, string> = {
  idle: "Request a paid challenge after the form is valid and consent is checked.",
  preparing_challenge: "Preparing payment challenge…",
  preparing: "Preparing payment challenge…",
  challenge_ready: "Review the payment summary, then connect your wallet to pay.",
  payment_required: "Review the payment summary, then connect your wallet to pay.",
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
  expired: "Payment requirement expired. Request a new challenge.",
  facilitator_unavailable: "Payment facilitator is temporarily unavailable. Try again later.",
  failed_before_submission:
    "We couldn’t prepare the payment authorization. No payment was submitted.",
  failed_after_submission: "We couldn’t complete payment. No audit was started.",
  failed: "We couldn’t complete payment. No audit was started.",
  payment_failed: "We couldn’t complete payment. No audit was started.",
  manual_review: "Payment needs manual review. Do not pay again.",
};

const PROGRESS_STEPS = [
  { id: "challenge", label: "Preparing payment challenge" },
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
  error?: string | null;
  /** Override status copy (e.g. server-authoritative settled messages). */
  statusMessage?: string | null;
  formReady?: boolean;
  busy?: boolean;
  onRequestChallenge?: () => void;
  onConnectAndPay?: () => void;
  onSwitchNetwork?: () => void;
  onRetryChallenge?: () => void;
}) {
  const {
    state: rawState,
    challenge,
    error,
    statusMessage,
    formReady = false,
    busy = false,
    onRequestChallenge,
    onConnectAndPay,
    onSwitchNetwork,
    onRetryChallenge,
  } = props;

  const state = normalizeState(rawState);
  const step = progressIndex(rawState);
  const statusText = statusMessage?.trim() || STATE_COPY[state] || STATE_COPY.idle;

  /** Pending confirmation is in-progress, not a destructive failure. */
  const isPendingWarning = state === "settlement_pending";
  const showErrorBox = Boolean(error) && !isPendingWarning;

  // Use includes() so TypeScript does not narrow `state` via boolean const (breaks later checks).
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

  /** Before challenge: primary is Request paid challenge. After ready: Connect wallet & pay. */
  const showPrimaryRequest =
    !challenge &&
    state !== "starting_audit" &&
    state !== "completed" &&
    state !== "settled" &&
    state !== "failed_after_submission";

  const showConnectAndPay =
    Boolean(challenge) &&
    (state === "challenge_ready" ||
      state === "wrong_network" ||
      state === "connecting_wallet" ||
      state === "awaiting_signature" ||
      state === "preparing_authorization" ||
      state === "failed_before_submission" ||
      state === "user_rejected");

  /** Secondary "Request new…" only when recovering — never both primary request labels for same ready state. */
  const showRequestNew =
    Boolean(challenge) &&
    (state === "expired" ||
      state === "failed_after_submission" ||
      state === "failed_before_submission" ||
      state === "user_rejected" ||
      state === "facilitator_unavailable" ||
      state === "challenge_ready");

  const canRequest =
    formReady &&
    !terminalBusy &&
    (state === "idle" ||
      state === "failed_after_submission" ||
      state === "failed_before_submission" ||
      state === "expired" ||
      state === "user_rejected" ||
      state === "facilitator_unavailable");

  const canPay =
    Boolean(challenge) &&
    formReady &&
    !terminalBusy &&
    state !== "completed" &&
    state !== "settled";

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

      {challenge ? (
        <dl
          className="mt-4 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(6rem,auto)_1fr]"
          data-testid="payment-challenge-summary"
        >
          <dt className="text-[var(--al-color-charcoal-muted)]">Network</dt>
          <dd className="m-0 min-w-0 break-words font-medium text-[var(--al-color-charcoal)]">
            {challenge.networkLabel}
            {challenge.networkCaip2 ? (
              <span className="mt-0.5 block text-xs font-normal text-[var(--al-color-charcoal-muted)]">
                {challenge.networkCaip2}
              </span>
            ) : null}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Asset</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {challenge.assetSymbol}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Amount</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {challenge.amountDisplay}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Recipient</dt>
          <dd className="m-0 min-w-0 break-all font-medium text-[var(--al-color-charcoal)]">
            {challenge.recipientSummary}
          </dd>
          {challenge.targetDisplay ? (
            <>
              <dt className="text-[var(--al-color-charcoal-muted)]">Target</dt>
              <dd className="m-0 min-w-0 break-all font-medium text-[var(--al-color-charcoal)]">
                {challenge.targetDisplay}
              </dd>
            </>
          ) : null}
          <dt className="text-[var(--al-color-charcoal-muted)]">Expires</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {new Date(challenge.expiresAt).toLocaleString()}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Operation</dt>
          <dd className="m-0 break-all font-medium text-[var(--al-color-charcoal)]">
            {challenge.protectedOperation ?? "POST /asp/v1/audit"}
          </dd>
        </dl>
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

      {!formReady ? (
        <p
          className="mt-3 text-xs leading-5 text-[var(--al-color-charcoal-muted)]"
          data-testid="payment-form-gate"
        >
          Enter a valid public target URL and confirm consent to enable paid actions.
        </p>
      ) : null}

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {showPrimaryRequest ? (
          <PrimaryButton
            type="button"
            onClick={onRequestChallenge}
            disabled={!canRequest}
            data-testid="paid-request-challenge"
            className="w-full sm:w-auto"
          >
            Request paid challenge
          </PrimaryButton>
        ) : null}

        {showConnectAndPay ? (
          <PrimaryButton
            type="button"
            onClick={onConnectAndPay}
            disabled={!canPay}
            data-testid="paid-connect-and-pay"
            className="w-full sm:w-auto"
          >
            Connect wallet &amp; pay
          </PrimaryButton>
        ) : null}

        {(state === "wrong_network" || state === "challenge_ready") && challenge ? (
          <SecondaryButton
            type="button"
            onClick={onSwitchNetwork}
            disabled={terminalBusy}
            data-testid="paid-switch-network"
            className="w-full sm:w-auto"
          >
            Switch to X Layer testnet
          </SecondaryButton>
        ) : null}

        {showRequestNew && !showPrimaryRequest ? (
          <SecondaryButton
            type="button"
            onClick={onRetryChallenge}
            disabled={terminalBusy}
            data-testid="paid-retry-challenge"
            className="w-full sm:w-auto"
          >
            Request new payment challenge
          </SecondaryButton>
        ) : null}
      </div>
    </section>
  );
}
