/**
 * wagmi + RainbowKit config for AgentLint web.
 * SSR-enabled: no window.ethereum access during server render.
 * No auto-connect popup; reconnect may restore a previously approved connector silently after hydration.
 */

import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { http } from "wagmi";
import { XLAYER_TESTNET_RPC_URL, xLayerTestnet } from "./xlayer-chain";

/**
 * WalletConnect Cloud project id (public). Injected wallets work without a real id;
 * set NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID for WalletConnect QR flows.
 */
const walletConnectProjectId =
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim() || "agentlint-local-dev";

export const wagmiConfig = getDefaultConfig({
  appName: "AgentLint",
  appDescription: "Passive public readiness audits for agents, MCP services, and APIs.",
  appUrl: "https://agentlint.local",
  projectId: walletConnectProjectId,
  chains: [xLayerTestnet],
  transports: {
    [xLayerTestnet.id]: http(XLAYER_TESTNET_RPC_URL),
  },
  ssr: true,
  // Do not open wallet modal or request accounts on mount.
  // Default storage may persist connector preference only (no payment secrets).
});

export type AgentLintWagmiConfig = typeof wagmiConfig;
