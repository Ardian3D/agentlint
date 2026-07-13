"use client";

/**
 * Phase 7 payment UX panel — Phase 6 design system only (no redesign).
 * Testnet labels; never auto-connect wallet; never show signed payloads.
 */

import { Badge } from "./ui/badge";
import { PrimaryButton, SecondaryButton } from "./ui/buttons";

export type PaymentUiState =
  | "idle"
  | "payment_required"
  | "wallet_unsupported"
  | "preparing"
  | "awaiting_signature"
  | "verifying"
  | "settling"
  | "paid"
  | "expired"
  | "rejected"
  | "facilitator_unavailable"
  | "payment_failed"
  | "settlement_pending"
  | "audit_starting";

export type PaymentChallengeSummary = {
  networkLabel: string;
  assetSymbol: string;
  amountDisplay: string;
  recipientSummary: string;
  expiresAt: string;
  requirementId: string;
  testnet: true;
};

const STATE_COPY: Record<PaymentUiState, string> = {
  idle: "Paid audits require a testnet x402 payment before the scan starts.",
  payment_required: "Payment required (X Layer testnet). Review the summary before signing.",
  wallet_unsupported: "No compatible browser wallet was detected for this network.",
  preparing: "Preparing payment requirements…",
  awaiting_signature: "Confirm the payment in your wallet. AgentLint never asks for a seed phrase.",
  verifying: "Verifying payment authorization…",
  settling: "Settling payment on X Layer testnet…",
  paid: "Payment settled. Starting exactly one audit…",
  expired: "Payment requirement expired. Request a new challenge.",
  rejected: "Payment was rejected. The audit was not started.",
  facilitator_unavailable: "Payment facilitator is temporarily unavailable. Try again later.",
  payment_failed: "Payment failed. No audit was started.",
  settlement_pending:
    "Settlement is still confirming. Do not pay again — refresh to restore state from the server.",
  audit_starting: "Payment settled. Audit is starting…",
};

// Note: raw PAYMENT-SIGNATURE / authorization payloads are never rendered here.

export function PaymentPanel(props: {
  state: PaymentUiState;
  challenge?: PaymentChallengeSummary | null;
  onConnectWallet?: () => void;
  onSwitchNetwork?: () => void;
  onRetryChallenge?: () => void;
}) {
  const { state, challenge, onConnectWallet, onSwitchNetwork, onRetryChallenge } = props;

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
          <Badge variant="warning">X Layer testnet</Badge>
        </span>
      </div>
      <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
        {STATE_COPY[state]}
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
        Faucet test assets have no real monetary value. Never enter a seed phrase or private key.
      </p>

      {challenge ? (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-[var(--al-color-charcoal-muted)]">Network</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {challenge.networkLabel}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Asset</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {challenge.assetSymbol} (testnet)
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Amount</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {challenge.amountDisplay}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Recipient</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {challenge.recipientSummary}
          </dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Expires</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">
            {new Date(challenge.expiresAt).toLocaleString()}
          </dd>
        </dl>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {state === "payment_required" || state === "wallet_unsupported" ? (
          <PrimaryButton type="button" onClick={onConnectWallet}>
            Connect wallet
          </PrimaryButton>
        ) : null}
        {state === "wallet_unsupported" || state === "payment_required" ? (
          <SecondaryButton type="button" onClick={onSwitchNetwork}>
            Switch to X Layer testnet
          </SecondaryButton>
        ) : null}
        {state === "expired" || state === "payment_failed" || state === "rejected" ? (
          <SecondaryButton type="button" onClick={onRetryChallenge}>
            Request new payment challenge
          </SecondaryButton>
        ) : null}
      </div>
    </section>
  );
}
