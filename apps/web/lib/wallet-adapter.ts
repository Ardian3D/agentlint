/**
 * Chain helpers for X Layer testnet.
 * Wallet connection / switch / account state is owned by wagmi + RainbowKit.
 * This module no longer calls window.ethereum, eth_requestAccounts, or
 * wallet_switchEthereumChain — those paths are retired.
 */

export {
  XLAYER_TESTNET_CHAIN_ID,
  XLAYER_TESTNET_CHAIN_ID_HEX,
  XLAYER_TESTNET_CAIP2,
  isXLayerTestnet,
  shortenAddress,
  xLayerTestnet,
} from "./xlayer-chain";
