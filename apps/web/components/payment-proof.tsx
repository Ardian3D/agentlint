"use client";

/**
 * Safe payment proof UI — explorer link for settled testnet payments only.
 * Never renders full raw authorization, PAYMENT-SIGNATURE, or internal IDs.
 * Opening the explorer link must not trigger payment POSTs.
 */

import type { PublicPaymentProofView } from "@agentlint/shared";

export type PaymentProofProps = {
  proof: PublicPaymentProofView;
  /** Compact for report sidebar; default is success banner. */
  variant?: "success" | "report";
};

export function PaymentProof({ proof, variant = "success" }: PaymentProofProps) {
  const confirmedCopy =
    variant === "success"
      ? `${proof.amountDisplay} settled on ${proof.networkLabel}`
      : "Confirmed on X Layer testnet";

  return (
    <section
      className={
        variant === "success"
          ? "mt-4 rounded-[var(--al-radius-md)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-3 py-3"
          : "al-card-soft p-5 sm:p-6"
      }
      data-testid={variant === "success" ? "payment-success-proof" : "report-payment-proof"}
      aria-labelledby={
        variant === "success" ? "payment-success-proof-title" : "report-payment-proof-title"
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3
          id={variant === "success" ? "payment-success-proof-title" : "report-payment-proof-title"}
          className="text-sm font-semibold text-[var(--al-color-charcoal)]"
        >
          {variant === "success" ? "Payment confirmed" : "Payment proof"}
        </h3>
        <span
          className="inline-flex items-center rounded-full bg-[var(--al-color-warning-bg,var(--al-color-surface))] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--al-color-charcoal)]"
          data-testid="payment-proof-testnet-badge"
        >
          TESTNET
        </span>
      </div>

      <p
        className="mt-1 text-sm leading-6 text-[var(--al-color-charcoal-muted)]"
        data-testid="payment-proof-summary"
      >
        {confirmedCopy}
      </p>

      {variant === "report" ? (
        <dl
          className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(6rem,auto)_1fr]"
          data-testid="payment-proof-details"
        >
          <dt className="text-[var(--al-color-charcoal-muted)]">Network</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">{proof.networkLabel}</dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Asset</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">{proof.assetSymbol}</dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Amount</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">{proof.amountDisplay}</dd>
          <dt className="text-[var(--al-color-charcoal-muted)]">Status</dt>
          <dd className="m-0 font-medium text-[var(--al-color-charcoal)]">Confirmed</dd>
          {proof.txHashDisplay ? (
            <>
              <dt className="text-[var(--al-color-charcoal-muted)]">Transaction</dt>
              <dd className="m-0 font-mono text-xs font-medium text-[var(--al-color-charcoal)]">
                {proof.txHashDisplay}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}

      {proof.explorerUrl ? (
        <p className="mt-3">
          <a
            href={proof.explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--al-color-charcoal)] underline decoration-[var(--al-color-lime)] underline-offset-4 hover:text-[var(--al-color-charcoal)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--al-color-lime-dark)]"
            data-testid="payment-explorer-link"
            aria-label="View payment transaction on X Layer Testnet Explorer"
          >
            View transaction
            <span aria-hidden="true">↗</span>
          </a>
        </p>
      ) : (
        <p
          className="mt-2 text-xs text-[var(--al-color-charcoal-muted)]"
          data-testid="payment-proof-no-explorer"
        >
          Payment confirmed. Explorer link will appear when the transaction hash is available.
        </p>
      )}
    </section>
  );
}
