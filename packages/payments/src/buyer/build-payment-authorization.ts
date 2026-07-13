/**
 * Buyer-side payment authorization builder using official @okxweb3/x402-evm ExactEvmScheme.
 * Used by web wallet flow and offline fixtures. Never invents typed-data schemas.
 */

import { ExactEvmScheme } from "@okxweb3/x402-evm";
import type { PaymentPayloadV2, PaymentRequirementAccept } from "../contracts/types.js";
import { X402_PROTOCOL_VERSION } from "../contracts/types.js";
import { encodePaymentSignatureHeader } from "../contracts/headers.js";
import { stringifyJsonSafe } from "../contracts/json-safe.js";
import {
  XLAYER_TESTNET_USDT0_EIP712_NAME,
  XLAYER_TESTNET_USDT0_EIP712_VERSION,
} from "../config/x402-config.js";

/** Minimal EIP-1193 provider surface (browser wallet). */
export type Eip1193RequestProvider = {
  request: (args: { method: string; params?: unknown[] | object }) => Promise<unknown>;
};

export type BuyerSigner = {
  address: `0x${string}`;
  signTypedData: (message: {
    domain: Record<string, unknown>;
    types: Record<string, unknown>;
    primaryType: string;
    message: Record<string, unknown>;
  }) => Promise<`0x${string}`>;
};

/**
 * Build eth_signTypedData_v4 params JSON for EIP-1193 wallets.
 *
 * ExactEvmScheme passes BigInt for uint256 fields (value, validAfter, validBefore, chainId).
 * Wallets expect a JSON *string* param; bare JSON.stringify throws "Do not know how to serialize a BigInt".
 * Convert BigInt → decimal string only at this transport boundary (never Number()).
 */
export function buildSignTypedDataV4ParamsJson(input: {
  domain: Record<string, unknown>;
  types: Record<string, unknown>;
  primaryType: string;
  message: Record<string, unknown>;
}): string {
  return stringifyJsonSafe({
    types: {
      EIP712Domain: [
        { name: "name", type: "string" },
        { name: "version", type: "string" },
        { name: "chainId", type: "uint256" },
        { name: "verifyingContract", type: "address" },
      ],
      ...input.types,
    },
    primaryType: input.primaryType,
    domain: input.domain,
    message: input.message,
  });
}

/**
 * Wrap EIP-1193 provider as ClientEvmSigner for ExactEvmScheme.
 * Does not auto-connect; address must already be selected by user.
 */
export function createEip1193BuyerSigner(
  provider: Eip1193RequestProvider,
  address: `0x${string}`,
): BuyerSigner {
  return {
    address,
    async signTypedData(message) {
      // Keep BigInt through ExactEvmScheme; serialize only for the wallet JSON param.
      const typedDataJson = buildSignTypedDataV4ParamsJson(message);
      const signature = await provider.request({
        method: "eth_signTypedData_v4",
        params: [address, typedDataJson],
      });
      if (typeof signature !== "string" || !signature.startsWith("0x")) {
        throw new Error("Wallet returned an invalid signature.");
      }
      return signature as `0x${string}`;
    },
  };
}

export type BuildAuthorizationInput = {
  accepts: PaymentRequirementAccept;
  resource: string;
  signer: BuyerSigner;
  /** Optional RPC for ExactEvmScheme extension reads — not required for base EIP-3009. */
  rpcUrl?: string;
};

/**
 * Build official x402 V2 payment payload via ExactEvmScheme.createPaymentPayload.
 * Returns payload + PAYMENT-SIGNATURE header encoding.
 */
export async function buildOfficialPaymentAuthorization(input: BuildAuthorizationInput): Promise<{
  payload: PaymentPayloadV2;
  paymentSignatureHeader: string;
}> {
  const scheme = new ExactEvmScheme(
    input.signer as never,
    input.rpcUrl ? { rpcUrl: input.rpcUrl } : undefined,
  );

  // Prefer server challenge extra when it includes both domain fields; else official map.
  const extraIn = input.accepts.extra ?? {};
  const eip712Name =
    typeof extraIn.name === "string" && typeof extraIn.version === "string"
      ? extraIn.name
      : XLAYER_TESTNET_USDT0_EIP712_NAME;
  const eip712Version =
    typeof extraIn.name === "string" && typeof extraIn.version === "string"
      ? String(extraIn.version)
      : XLAYER_TESTNET_USDT0_EIP712_VERSION;

  const requirements = {
    scheme: input.accepts.scheme,
    network: input.accepts.network as `${string}:${string}`,
    asset: input.accepts.asset,
    amount: input.accepts.maxAmountRequired,
    payTo: input.accepts.payTo,
    maxTimeoutSeconds: input.accepts.maxTimeoutSeconds,
    extra: {
      ...extraIn,
      assetTransferMethod: (extraIn.assetTransferMethod as string) ?? "eip3009",
      name: eip712Name,
      version: eip712Version,
    },
  };

  let result: { x402Version?: number; payload?: unknown };
  try {
    result = await scheme.createPaymentPayload(X402_PROTOCOL_VERSION, requirements as never);
  } catch (err) {
    if (
      err instanceof Error &&
      /serialize a BigInt|Do not know how to serialize/i.test(err.message)
    ) {
      // Surface a safe stage error for UI; never include typed-data/signature content.
      const wrapped = new Error("PAYMENT_AUTHORIZATION_SERIALIZE_FAILED");
      wrapped.name = "PaymentAuthorizationSerializeError";
      throw wrapped;
    }
    throw err;
  }

  const payload: PaymentPayloadV2 = {
    x402Version: result.x402Version ?? X402_PROTOCOL_VERSION,
    scheme: input.accepts.scheme,
    network: input.accepts.network,
    payload: (result.payload ?? {}) as Record<string, unknown>,
    accepted: {
      scheme: input.accepts.scheme,
      network: input.accepts.network,
      maxAmountRequired: input.accepts.maxAmountRequired,
      asset: input.accepts.asset,
      payTo: input.accepts.payTo,
      resource: input.resource,
    },
  };

  // Inject requirementId into accepted.extra path used by server (via payload.payload or accepted)
  if (input.accepts.extra?.requirementId) {
    (payload.payload as Record<string, unknown>).requirementId = input.accepts.extra.requirementId;
  }

  // PAYMENT-SIGNATURE boundary: encode once via stringifyJsonSafe (BigInt → decimal string).
  return {
    payload,
    paymentSignatureHeader: encodePaymentSignatureHeader(payload),
  };
}

/**
 * Deterministic mock signer for offline tests — never a real key.
 * Signs with a fixed hex string (invalid on-chain; tests inject mock facilitator).
 */
export function createMockBuyerSigner(
  address = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
): BuyerSigner {
  return {
    address: address as `0x${string}`,
    async signTypedData() {
      return `0x${"ab".repeat(65)}` as `0x${string}`;
    },
  };
}
