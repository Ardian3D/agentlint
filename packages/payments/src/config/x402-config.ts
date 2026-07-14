import { z } from "zod";
import { DEFAULT_X402_EXPLORER_TX_BASE_URL, parseExplorerTxBaseUrl } from "./explorer.js";

/** Phase 7 allows only X Layer testnet. Mainnet is refused when paid mode is on. */
export const XLAYER_TESTNET_CHAIN_ID = 1952;
export const XLAYER_MAINNET_CHAIN_ID = 196;
export const XLAYER_TESTNET_CAIP2 = "eip155:1952";
export const XLAYER_MAINNET_CAIP2 = "eip155:196";

/**
 * Official `@okxweb3/x402-evm` ExactEvmScheme map for eip155:1952.
 * Verified on-chain bytecode during Phase 7 compatibility assessment.
 */
export const XLAYER_TESTNET_USDT0_ADDRESS = "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c";
export const XLAYER_TESTNET_USDT0_DECIMALS = 6;
export const XLAYER_TESTNET_USDT0_SYMBOL = "USDT0";
/**
 * EIP-712 domain for X Layer testnet USDT0 from official `@okxweb3/x402-evm` defaultAssets
 * (`eip155:1952`). Required by ExactEvmScheme.createPaymentPayload — not guessed.
 */
export const XLAYER_TESTNET_USDT0_EIP712_NAME = "USD\u20AE0";
export const XLAYER_TESTNET_USDT0_EIP712_VERSION = "1";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const booleanFromString = z.union([z.boolean(), z.string()]).transform((value) => {
  if (typeof value === "boolean") return value;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off", ""].includes(normalized)) return false;
  throw new Error(`Invalid boolean value: ${value}`);
});

function isValidEvmAddress(value: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function assertHttpsOrLocalhost(url: string, field: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${field} is not a valid URL`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${field} must not contain credentials`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal =
    host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  if (parsed.protocol === "https:") return;
  if (parsed.protocol === "http:" && isLocal) return;
  throw new Error(`${field} must use HTTPS (localhost HTTP allowed only for tests)`);
}

export const x402EnvSchema = z.object({
  X402_ENABLED: booleanFromString.default(false),
  X402_VERSION: z.coerce.number().int().default(2),
  X402_NETWORK: z.string().default(XLAYER_TESTNET_CAIP2),
  X402_CHAIN_ID: z.coerce.number().int().default(XLAYER_TESTNET_CHAIN_ID),
  X402_RPC_URL: z.string().default("https://testrpc.xlayer.tech/terigon"),
  X402_EXPLORER_URL: z.string().default("https://www.okx.com/web3/explorer/xlayer-test"),
  /**
   * Transaction explorer base (no trailing slash). Server builds full URL as
   * `${base}/${txHash}`. Must be HTTPS OKLink X Layer testnet path only.
   */
  X402_EXPLORER_TX_BASE_URL: z.string().default(DEFAULT_X402_EXPLORER_TX_BASE_URL),
  X402_ASSET_ADDRESS: z.string().default(XLAYER_TESTNET_USDT0_ADDRESS),
  X402_ASSET_SYMBOL: z.string().default(XLAYER_TESTNET_USDT0_SYMBOL),
  X402_ASSET_DECIMALS: z.coerce
    .number()
    .int()
    .min(0)
    .max(36)
    .default(XLAYER_TESTNET_USDT0_DECIMALS),
  /** Preferred Phase 7 name; PRD also uses X402_PAY_TO_ADDRESS. */
  X402_PAY_TO: z.string().optional(),
  X402_PAY_TO_ADDRESS: z.string().optional(),
  /**
   * Integer base units as decimal string (e.g. "10000" = 0.01 USDT0 @ 6 decimals).
   * Prefer this over ASP_PRICE_USD for authority.
   */
  X402_PRICE_BASE_UNITS: z.string().optional(),
  /** PRD display helper — converted only when base units unset. */
  ASP_PRICE_USD: z.string().optional().default("0.01"),
  X402_FACILITATOR_URL: z.string().default("https://web3.okx.com"),
  X402_VERIFY_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(15_000),
  X402_SETTLE_TIMEOUT_MS: z.coerce.number().int().positive().max(300_000).default(60_000),
  X402_CONFIRMATION_POLICY: z.enum(["sync", "async_pending"]).default("sync"),
  X402_PAYMENT_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(300),
  OKX_API_KEY: z.string().optional().default(""),
  OKX_API_SECRET: z.string().optional().default(""),
  OKX_API_PASSPHRASE: z.string().optional().default(""),
  /** Optional alias names from OKX portal docs */
  OKX_SECRET_KEY: z.string().optional().default(""),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export type X402EnvInput = z.infer<typeof x402EnvSchema>;

export type X402RuntimeConfig = {
  enabled: boolean;
  version: 2;
  network: string;
  chainId: number;
  rpcUrl: string;
  explorerUrl: string;
  /** Validated TX explorer base used to build public proof links (server-only). */
  explorerTxBaseUrl: string;
  assetAddress: string;
  assetSymbol: string;
  assetDecimals: number;
  payTo: string;
  priceBaseUnits: string;
  priceVersion: string;
  facilitatorUrl: string;
  verifyTimeoutMs: number;
  settleTimeoutMs: number;
  confirmationPolicy: "sync" | "async_pending";
  paymentTtlSeconds: number;
  okxApiKey: string;
  okxSecretKey: string;
  okxPassphrase: string;
  scheme: "exact";
  testnet: true;
};

function usdToBaseUnits(usd: string, decimals: number): string {
  const trimmed = usd.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error("ASP_PRICE_USD must be a non-negative decimal string");
  }
  const [whole, frac = ""] = trimmed.split(".");
  if (frac.length > decimals) {
    throw new Error("ASP_PRICE_USD has more fractional digits than asset decimals");
  }
  const padded = frac.padEnd(decimals, "0");
  const combined = `${whole}${padded}`.replace(/^0+(?=\d)/, "");
  return combined === "" ? "0" : combined;
}

function normalizeAddress(value: string): string {
  if (!isValidEvmAddress(value)) {
    throw new Error("Recipient/asset address must be a 20-byte hex address");
  }
  return value.toLowerCase();
}

/**
 * Load and validate x402 configuration.
 * When enabled=false, incomplete payment fields are tolerated.
 * When enabled=true (or production + enabled), fail closed on incomplete/mainnet/invalid config.
 */
export function loadX402Config(source: NodeJS.ProcessEnv = process.env): X402RuntimeConfig {
  const parsed = x402EnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid x402 environment configuration: ${details}`);
  }
  const env = parsed.data;
  const enabled = env.X402_ENABLED;

  if (env.X402_VERSION !== 2) {
    throw new Error("X402_VERSION must be 2 for Phase 7");
  }

  const network = env.X402_NETWORK.trim();
  const chainId = env.X402_CHAIN_ID;
  const caipMatch = /^eip155:(\d+)$/.exec(network);
  if (!caipMatch) {
    throw new Error("X402_NETWORK must be CAIP-2 eip155:<chainId>");
  }
  const networkChainId = Number(caipMatch[1]);
  if (networkChainId !== chainId) {
    throw new Error("X402_NETWORK chain id must match X402_CHAIN_ID");
  }

  // Phase 7 hard rule: never enable mainnet paid mode.
  if (enabled) {
    if (chainId === XLAYER_MAINNET_CHAIN_ID || network === XLAYER_MAINNET_CAIP2) {
      throw new Error(
        "Phase 7 refuses mainnet (eip155:196). Use X Layer testnet eip155:1952 only.",
      );
    }
    if (chainId !== XLAYER_TESTNET_CHAIN_ID || network !== XLAYER_TESTNET_CAIP2) {
      throw new Error(
        `Phase 7 paid mode only supports ${XLAYER_TESTNET_CAIP2} (got ${network} / ${chainId})`,
      );
    }
  }

  assertHttpsOrLocalhost(env.X402_RPC_URL, "X402_RPC_URL");
  assertHttpsOrLocalhost(env.X402_FACILITATOR_URL, "X402_FACILITATOR_URL");
  try {
    assertHttpsOrLocalhost(env.X402_EXPLORER_URL, "X402_EXPLORER_URL");
  } catch {
    // Explorer is display-only; still require URL shape without credentials.
    const u = new URL(env.X402_EXPLORER_URL);
    if (u.username || u.password) throw new Error("X402_EXPLORER_URL must not contain credentials");
  }

  // TX proof explorer base — strict allowlist (testnet only); fail closed on bad config.
  const explorerTxBaseUrl = parseExplorerTxBaseUrl(env.X402_EXPLORER_TX_BASE_URL);

  const payToRaw = (env.X402_PAY_TO || env.X402_PAY_TO_ADDRESS || "").trim();
  const assetAddress = normalizeAddress(env.X402_ASSET_ADDRESS);

  let priceBaseUnits = (env.X402_PRICE_BASE_UNITS || "").trim();
  if (!priceBaseUnits) {
    priceBaseUnits = usdToBaseUnits(env.ASP_PRICE_USD ?? "0.01", env.X402_ASSET_DECIMALS);
  }
  if (!/^\d+$/.test(priceBaseUnits) || priceBaseUnits === "0") {
    throw new Error("X402_PRICE_BASE_UNITS must be a positive integer string");
  }

  const secret = env.OKX_API_SECRET || env.OKX_SECRET_KEY || "";

  if (enabled) {
    if (!payToRaw) {
      throw new Error("X402_PAY_TO (or X402_PAY_TO_ADDRESS) is required when X402_ENABLED=true");
    }
    const payTo = normalizeAddress(payToRaw);
    if (payTo === ZERO_ADDRESS) {
      throw new Error("X402_PAY_TO cannot be the zero address");
    }
    if (assetAddress === ZERO_ADDRESS) {
      throw new Error("X402_ASSET_ADDRESS cannot be the zero address");
    }
    // Production paid mode requires facilitator credentials (tests inject mock transport).
    if (env.NODE_ENV === "production") {
      if (!env.OKX_API_KEY || !secret || !env.OKX_API_PASSPHRASE) {
        throw new Error(
          "Production paid mode requires OKX_API_KEY, OKX_API_SECRET (or OKX_SECRET_KEY), and OKX_API_PASSPHRASE",
        );
      }
    }
    return {
      enabled: true,
      version: 2,
      network,
      chainId,
      rpcUrl: env.X402_RPC_URL,
      explorerUrl: env.X402_EXPLORER_URL,
      explorerTxBaseUrl,
      assetAddress,
      assetSymbol: env.X402_ASSET_SYMBOL,
      assetDecimals: env.X402_ASSET_DECIMALS,
      payTo,
      priceBaseUnits,
      priceVersion: `v1:${priceBaseUnits}:${assetAddress}:${network}`,
      facilitatorUrl: env.X402_FACILITATOR_URL,
      verifyTimeoutMs: env.X402_VERIFY_TIMEOUT_MS,
      settleTimeoutMs: env.X402_SETTLE_TIMEOUT_MS,
      confirmationPolicy: env.X402_CONFIRMATION_POLICY,
      paymentTtlSeconds: env.X402_PAYMENT_TTL_SECONDS,
      okxApiKey: env.OKX_API_KEY,
      okxSecretKey: secret,
      okxPassphrase: env.OKX_API_PASSPHRASE,
      scheme: "exact",
      testnet: true,
    };
  }

  // Disabled: return safe defaults without requiring payTo (dev free path).
  return {
    enabled: false,
    version: 2,
    network: network || XLAYER_TESTNET_CAIP2,
    chainId: chainId || XLAYER_TESTNET_CHAIN_ID,
    rpcUrl: env.X402_RPC_URL,
    explorerUrl: env.X402_EXPLORER_URL,
    explorerTxBaseUrl,
    assetAddress,
    assetSymbol: env.X402_ASSET_SYMBOL,
    assetDecimals: env.X402_ASSET_DECIMALS,
    payTo: payToRaw && isValidEvmAddress(payToRaw) ? normalizeAddress(payToRaw) : ZERO_ADDRESS,
    priceBaseUnits,
    priceVersion: `v1:${priceBaseUnits}:${assetAddress}:${network}`,
    facilitatorUrl: env.X402_FACILITATOR_URL,
    verifyTimeoutMs: env.X402_VERIFY_TIMEOUT_MS,
    settleTimeoutMs: env.X402_SETTLE_TIMEOUT_MS,
    confirmationPolicy: env.X402_CONFIRMATION_POLICY,
    paymentTtlSeconds: env.X402_PAYMENT_TTL_SECONDS,
    okxApiKey: env.OKX_API_KEY,
    okxSecretKey: secret,
    okxPassphrase: env.OKX_API_PASSPHRASE,
    scheme: "exact",
    testnet: true,
  };
}

export function formatAmountForDisplay(
  baseUnits: string,
  decimals: number,
  symbol: string,
): string {
  if (!/^\d+$/.test(baseUnits)) return `${baseUnits} ${symbol}`;
  if (decimals === 0) return `${baseUnits} ${symbol}`;
  const padded = baseUnits.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals) || "0";
  const frac = padded.slice(-decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac} ${symbol} (testnet)` : `${whole} ${symbol} (testnet)`;
}

export function summarizeRecipient(address: string): string {
  if (!isValidEvmAddress(address)) return "configured recipient";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
