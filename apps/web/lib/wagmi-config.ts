/**
 * wagmi + RainbowKit config for AgentLint web.
 * SSR-enabled: no window.ethereum access during server render.
 * No auto-connect popup; reconnect may restore a previously approved connector silently after hydration.
 */

import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { http } from "wagmi";
import { XLAYER_TESTNET_RPC_URL, xLayerTestnet } from "./xlayer-chain";

/** Public production origin for wallet/app metadata (WalletConnect pairing UIs show this). */
export const APP_PUBLIC_URL = "https://agentlint.aimlabs.web.id";

/** Icon shown by wallets next to the app name (Next.js app icon route). */
export const APP_ICON_URL = `${APP_PUBLIC_URL}/icon.png`;

/** Env var that must hold the WalletConnect Cloud project id (public value, not a secret). */
export const WALLETCONNECT_PROJECT_ID_ENV = "NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID";

/**
 * Obvious non-functional placeholder used only when the env var is absent.
 * Injected wallets (OKX Wallet, MetaMask, …) still connect; only the
 * WalletConnect QR relay flow is unavailable until a real id is configured.
 */
export const WALLETCONNECT_PLACEHOLDER_PROJECT_ID = "walletconnect-project-id-not-configured";

/**
 * Resolve the WalletConnect project id from the environment.
 * Never hardcode a real id; the placeholder keeps getDefaultConfig satisfied
 * without pretending a working WalletConnect setup exists.
 */
export function resolveWalletConnectProjectId(raw: string | undefined): {
  projectId: string;
  isConfigured: boolean;
} {
  const trimmed = raw?.trim();
  if (trimmed) return { projectId: trimmed, isConfigured: true };
  return { projectId: WALLETCONNECT_PLACEHOLDER_PROJECT_ID, isConfigured: false };
}

const walletConnect = resolveWalletConnectProjectId(
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID,
);

// Operator signal only (browser console): QR pairing needs a real project id.
// Injected-wallet connections are unaffected.
if (!walletConnect.isConfigured && typeof window !== "undefined") {
  console.warn(
    `[AgentLint] ${WALLETCONNECT_PROJECT_ID_ENV} is not set — ` +
      "WalletConnect QR pairing is unavailable; injected wallets still work. " +
      "Set the project id from cloud.walletconnect.com and rebuild the web app.",
  );
}

export const wagmiConfig = getDefaultConfig({
  appName: "AgentLint",
  appDescription: "Passive public readiness audits for agents, MCP services, and APIs.",
  appUrl: APP_PUBLIC_URL,
  appIcon: APP_ICON_URL,
  projectId: walletConnect.projectId,
  chains: [xLayerTestnet],
  transports: {
    [xLayerTestnet.id]: http(XLAYER_TESTNET_RPC_URL),
  },
  ssr: true,
  // Do not open wallet modal or request accounts on mount.
  // Default storage may persist connector preference only (no payment secrets).
});

export type AgentLintWagmiConfig = typeof wagmiConfig;
