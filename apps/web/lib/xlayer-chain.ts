/**
 * X Layer testnet chain definition (viem).
 * Matches server-authoritative x402 config (chain 1952 only).
 * Browser may know chain config; server challenge remains authority for
 * amount / asset / recipient / resource / expiry / requirement id.
 */

import { defineChain } from "viem";

/** Decimal chain id — must match packages/payments XLAYER_TESTNET_CHAIN_ID. */
export const XLAYER_TESTNET_CHAIN_ID = 1952;

/** Hex chain id for wallet_switchEthereumChain (0x7a0). */
export const XLAYER_TESTNET_CHAIN_ID_HEX = "0x7a0" as const;

/** CAIP-2 network id used in x402 accepts. */
export const XLAYER_TESTNET_CAIP2 = "eip155:1952" as const;

export const XLAYER_TESTNET_RPC_URL = "https://testrpc.xlayer.tech/terigon";
export const XLAYER_TESTNET_EXPLORER_URL = "https://www.okx.com/web3/explorer/xlayer-test";

/**
 * viem chain for X Layer testnet only.
 * Do not introduce X Layer mainnet (196) in the wallet stack.
 */
export const xLayerTestnet = defineChain({
  id: XLAYER_TESTNET_CHAIN_ID,
  name: "X Layer Testnet",
  nativeCurrency: {
    name: "OKB",
    symbol: "OKB",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [XLAYER_TESTNET_RPC_URL],
    },
  },
  blockExplorers: {
    default: {
      name: "OKX X Layer Testnet Explorer",
      url: XLAYER_TESTNET_EXPLORER_URL,
    },
  },
  testnet: true,
});

export function isXLayerTestnet(chainId: number | undefined | null): boolean {
  return chainId === XLAYER_TESTNET_CHAIN_ID;
}

/** Shorten 0x address for display (never private keys). */
export function shortenAddress(address: string, left = 6, right = 4): string {
  if (!address || address.length < left + right + 2) return address;
  return `${address.slice(0, left)}…${address.slice(-right)}`;
}
