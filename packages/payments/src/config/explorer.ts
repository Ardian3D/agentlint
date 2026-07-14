/**
 * Server-authoritative X Layer testnet explorer TX URL builder.
 * Client never supplies explorer base or raw payment secrets.
 */

/** Default OKLink X Layer testnet transaction path (no trailing slash on base). */
export const DEFAULT_X402_EXPLORER_TX_BASE_URL =
  "https://www.oklink.com/x-layer-testnet/tx" as const;

/** Allowed hosts for explorer TX base (testnet only). */
const ALLOWED_EXPLORER_HOSTS = new Set(["www.oklink.com"]);

/** Settlement tx hash shape (32-byte hex). */
export const SETTLEMENT_TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;

export function isValidSettlementTxHash(value: string | null | undefined): value is string {
  return typeof value === "string" && SETTLEMENT_TX_HASH_RE.test(value);
}

/**
 * Validate explorer TX base URL at config load.
 * HTTPS only, allowlisted host, no credentials/query/fragment, testnet path only.
 */
export function parseExplorerTxBaseUrl(raw: string | undefined | null): string {
  const input = (raw ?? DEFAULT_X402_EXPLORER_TX_BASE_URL).trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error("X402_EXPLORER_TX_BASE_URL is not a valid URL");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("X402_EXPLORER_TX_BASE_URL must use HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new Error("X402_EXPLORER_TX_BASE_URL must not contain credentials");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("X402_EXPLORER_TX_BASE_URL must not contain query or fragment");
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_EXPLORER_HOSTS.has(host)) {
    throw new Error(
      `X402_EXPLORER_TX_BASE_URL host is not allowlisted (got ${host}; expected www.oklink.com)`,
    );
  }

  // Reject mainnet explorer paths and require testnet path segment.
  const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
  if (path.includes("x-layer-mainnet") || path.includes("/x-layer/tx")) {
    throw new Error("X402_EXPLORER_TX_BASE_URL must not use X Layer mainnet");
  }
  if (!path.includes("x-layer-testnet")) {
    throw new Error("X402_EXPLORER_TX_BASE_URL must use X Layer testnet path only");
  }
  if (!path.endsWith("/tx")) {
    throw new Error("X402_EXPLORER_TX_BASE_URL must end with /tx");
  }

  // Canonical form without trailing slash
  return `${parsed.origin}${path}`;
}

/**
 * Build full explorer URL for a validated settlement tx hash.
 * Returns null when hash is missing/invalid (caller still shows “Payment confirmed”).
 */
export function buildExplorerTxUrl(
  explorerTxBaseUrl: string,
  txHash: string | null | undefined,
): string | null {
  if (!isValidSettlementTxHash(txHash)) return null;
  const base = explorerTxBaseUrl.replace(/\/+$/, "");
  return `${base}/${txHash}`;
}

/** Shorten 0x hash for display (never private keys). */
export function shortenTxHash(txHash: string, left = 6, right = 4): string {
  if (!isValidSettlementTxHash(txHash)) return "";
  return `${txHash.slice(0, left)}…${txHash.slice(-right)}`;
}
