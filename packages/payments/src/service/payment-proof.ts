/**
 * Safe public payment proof for settled intents only.
 * Never includes intent id, audit UUID, requirement hash, signatures, or facilitator blobs.
 */

import {
  formatAmountForDisplay,
  summarizeRecipient,
  type X402RuntimeConfig,
} from "../config/x402-config.js";
import { buildExplorerTxUrl, isValidSettlementTxHash, shortenTxHash } from "../config/explorer.js";
/** Minimal intent fields required for public proof (DB or in-memory record). */
export type PaymentProofSource = {
  status: string;
  requirementId: string;
  amountBaseUnits: string;
  assetDecimals: number;
  assetSymbol: string;
  recipient: string;
  settlementTxHash: string | null;
};

export type PublicPaymentProof = {
  schemaVersion: "payment-proof-v1";
  /** Always settled when present. */
  status: "settled";
  networkLabel: string;
  testnet: true;
  assetSymbol: string;
  amountDisplay: string;
  recipientSummary: string;
  /** Shortened hash only; full hash lives only inside explorerUrl when present. */
  txHashDisplay: string | null;
  /** Server-built explorer URL; null when tx hash unavailable/invalid. */
  explorerUrl: string | null;
};

/** Product-facing asset label (USD₮0) while storage may use USDT0. */
export function displayAssetSymbol(symbol: string): string {
  const s = symbol.trim();
  if (s === "USDT0" || s === "USD₮0" || s.toUpperCase() === "USDT0") return "USD₮0";
  return s || "USD₮0";
}

/** Amount display without trailing "(testnet)" noise — TESTNET is shown separately. */
export function formatProofAmountDisplay(
  baseUnits: string,
  decimals: number,
  symbol: string,
): string {
  const raw = formatAmountForDisplay(baseUnits, decimals, displayAssetSymbol(symbol));
  return raw.replace(/\s*\(testnet\)\s*$/i, "").trim();
}

/**
 * Build safe proof from a settled payment intent.
 * Returns null when intent is not settled (pending/verified never get explorer links).
 */
export function buildPublicPaymentProof(
  intent: PaymentProofSource,
  config: Pick<X402RuntimeConfig, "explorerTxBaseUrl" | "assetSymbol" | "assetDecimals">,
  options?: {
    log?: (code: string, fields?: Record<string, unknown>) => void;
  },
): PublicPaymentProof | null {
  if (intent.status !== "settled") {
    return null;
  }

  const assetSymbol = displayAssetSymbol(intent.assetSymbol || config.assetSymbol);
  const amountDisplay = formatProofAmountDisplay(
    intent.amountBaseUnits,
    intent.assetDecimals ?? config.assetDecimals,
    assetSymbol,
  );

  const rawTx = intent.settlementTxHash;
  let txHashDisplay: string | null = null;
  let explorerUrl: string | null = null;

  if (isValidSettlementTxHash(rawTx)) {
    txHashDisplay = shortenTxHash(rawTx);
    explorerUrl = buildExplorerTxUrl(config.explorerTxBaseUrl, rawTx);
  } else {
    // Settled without usable hash — still confirmed; omit link; safe diagnostic only.
    options?.log?.("SETTLEMENT_TX_UNAVAILABLE", {
      requirementIdPrefix: intent.requirementId?.slice(0, 12),
      hasTxField: Boolean(rawTx),
    });
  }

  return {
    schemaVersion: "payment-proof-v1",
    status: "settled",
    networkLabel: "X Layer testnet",
    testnet: true,
    assetSymbol,
    amountDisplay,
    recipientSummary: summarizeRecipient(intent.recipient),
    txHashDisplay,
    explorerUrl,
  };
}
