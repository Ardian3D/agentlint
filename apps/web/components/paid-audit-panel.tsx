"use client";

/**
 * Paid ASP audit panel — wallet connect only on click; official x402 authorization.
 * Free preview path remains separate (AuditForm). Never logs signatures.
 */

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PaymentPanel, type PaymentChallengeSummary, type PaymentUiState } from "./payment-panel";
import { PrimaryButton, SecondaryButton } from "./ui/buttons";
import { validateTargetUrlClient } from "../lib/validate-url";
import type { PaymentChallengeDetails } from "../lib/api-client";
import {
  connectWalletOnClick,
  ensureXLayerTestnet,
  requestPaymentChallenge,
  signAndSubmitPaidAudit,
  type PaidFlowState,
} from "../lib/paid-audit-flow";

function toUiState(s: PaidFlowState): PaymentUiState {
  if (s === "wrong_chain") return "wallet_unsupported";
  if (s === "locked") return "preparing";
  return s as PaymentUiState;
}

function toChallengeSummary(c: PaymentChallengeDetails): PaymentChallengeSummary {
  return {
    networkLabel: c.networkLabel,
    assetSymbol: c.assetSymbol,
    amountDisplay: c.amountDisplay,
    recipientSummary: c.recipientSummary,
    expiresAt: c.expiresAt,
    requirementId: c.requirementId,
    testnet: true,
  };
}

export function PaidAuditPanel() {
  const router = useRouter();
  const [targetUrl, setTargetUrl] = useState("");
  const [state, setState] = useState<PaidFlowState>("idle");
  const [challenge, setChallenge] = useState<PaymentChallengeDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState<string | null>(null);
  /** UI lock for buttons/inputs (render-safe). */
  const [busy, setBusy] = useState(false);
  /** Synchronous re-entry guard for concurrent clicks (handlers only). */
  const lockedRef = useRef(false);

  const stableIdem = useCallback(() => {
    if (idemKey) return idemKey;
    const k =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `paid-${Date.now()}`;
    setIdemKey(k);
    return k;
  }, [idemKey]);

  const onRequestChallenge = useCallback(async () => {
    if (lockedRef.current) return;
    setError(null);
    const validation = validateTargetUrlClient(targetUrl);
    if (!validation.ok) {
      setError(validation.message);
      return;
    }
    lockedRef.current = true;
    setBusy(true);
    setState("preparing");
    try {
      const result = await requestPaymentChallenge(
        { targetUrl: validation.normalized, reportVisibility: "unlisted" },
        stableIdem(),
      );
      if (result.kind === "challenge") {
        setChallenge(result.challenge);
        setState("payment_required");
        return;
      }
      if (result.kind === "accepted") {
        setState("paid");
        router.push(`/audits/${encodeURIComponent(result.response.data.publicHandle)}`);
        return;
      }
      if (result.kind === "settlement_pending") {
        setState("settlement_pending");
        setError(result.message);
        return;
      }
      setState(result.state);
      setError(result.message);
    } finally {
      lockedRef.current = false;
      setBusy(false);
    }
  }, [targetUrl, stableIdem, router]);

  const onConnectAndPay = useCallback(async () => {
    if (lockedRef.current || !challenge) return;
    lockedRef.current = true;
    setBusy(true);
    setError(null);
    try {
      setState("preparing");
      let provider;
      let address: `0x${string}`;
      try {
        const connected = await connectWalletOnClick();
        provider = connected.provider;
        address = connected.address;
      } catch {
        setState("wallet_unsupported");
        setError("No compatible browser wallet was detected.");
        return;
      }

      try {
        await ensureXLayerTestnet(provider);
      } catch {
        setState("wrong_chain");
        setError("Switch to X Layer testnet (chain 1952) to continue.");
        return;
      }

      setState("awaiting_signature");
      const validation = validateTargetUrlClient(targetUrl);
      if (!validation.ok) {
        setError(validation.message);
        setState("payment_required");
        return;
      }

      setState("verifying");
      const result = await signAndSubmitPaidAudit({
        body: { targetUrl: validation.normalized, reportVisibility: "unlisted" },
        idempotencyKey: stableIdem(),
        challenge,
        provider,
        address,
      });

      if (result.kind === "accepted") {
        setState("audit_starting");
        router.push(`/audits/${encodeURIComponent(result.response.data.publicHandle)}`);
        return;
      }
      if (result.kind === "settlement_pending") {
        setState("settlement_pending");
        setError(result.message);
        return;
      }
      if (result.kind === "challenge") {
        setChallenge(result.challenge);
        setState("payment_required");
        return;
      }
      setState(result.state);
      setError(result.message);
    } finally {
      lockedRef.current = false;
      setBusy(false);
    }
  }, [challenge, targetUrl, stableIdem, router]);

  const onSwitchNetwork = useCallback(async () => {
    try {
      const { provider } = await connectWalletOnClick();
      await ensureXLayerTestnet(provider);
      setState(challenge ? "payment_required" : "idle");
      setError(null);
    } catch {
      setState("wrong_chain");
      setError("Could not switch to X Layer testnet.");
    }
  }, [challenge]);

  const onRetryChallenge = useCallback(() => {
    setIdemKey(null);
    setChallenge(null);
    setState("idle");
    setError(null);
  }, []);

  return (
    <div className="space-y-4" data-testid="paid-audit-panel">
      <div className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-5 sm:p-6">
        <h2 className="text-sm font-semibold tracking-tight text-[var(--al-color-charcoal)]">
          Paid audit (X Layer testnet)
        </h2>
        <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
          Optional paid path via x402. Free preview remains available above. Testnet only — never
          enter a seed phrase.
        </p>
        <label className="mt-4 block text-xs font-medium text-[var(--al-color-charcoal)]">
          Target URL
          <input
            className="mt-1 w-full rounded-md border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] px-3 py-2 text-sm"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://example.com/agent"
            data-testid="paid-target-url"
            disabled={busy || state === "awaiting_signature" || state === "verifying"}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryButton
            type="button"
            onClick={() => void onRequestChallenge()}
            disabled={
              busy || !targetUrl.trim() || state === "verifying" || state === "awaiting_signature"
            }
            data-testid="paid-request-challenge"
          >
            Request paid challenge
          </PrimaryButton>
          {challenge ? (
            <SecondaryButton
              type="button"
              onClick={() => void onConnectAndPay()}
              disabled={busy || state === "settlement_pending" || state === "verifying"}
              data-testid="paid-connect-and-pay"
            >
              Connect wallet &amp; pay
            </SecondaryButton>
          ) : null}
        </div>
        {error ? (
          <p className="mt-2 text-sm text-[var(--al-color-danger)]" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <PaymentPanel
        state={toUiState(state)}
        challenge={challenge ? toChallengeSummary(challenge) : null}
        onConnectWallet={() => void onConnectAndPay()}
        onSwitchNetwork={() => void onSwitchNetwork()}
        onRetryChallenge={onRetryChallenge}
      />
    </div>
  );
}
