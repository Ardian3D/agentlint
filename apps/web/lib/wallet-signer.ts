/**
 * Thin adapter: wagmi/viem wallet client → official ExactEvmScheme BuyerSigner.
 * Does not maintain account/network state, detect injected wallets, or store signatures.
 * Reuses createEip1193BuyerSigner so BigInt typed-data serialization stays server-proven.
 */

import { createEip1193BuyerSigner, type BuyerSigner } from "@agentlint/payments/browser";

/**
 * Minimal request surface. Intentionally loose so viem WalletClient.request
 * (typed EIP-1193 union) can be wrapped without fighting package method unions.
 */
export type WalletRequestClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request: (...args: any[]) => Promise<unknown>;
};

/**
 * Convert a connected viem WalletClient into the signer interface required by
 * buildOfficialPaymentAuthorization / ExactEvmScheme.
 * Address must already be selected by the user (wagmi connection).
 */
export function createWalletClientBuyerSigner(
  walletClient: WalletRequestClient,
  address: `0x${string}`,
): BuyerSigner {
  return createEip1193BuyerSigner(
    {
      request: (args) =>
        walletClient.request({
          method: args.method,
          params: args.params,
        }),
    },
    address,
  );
}
