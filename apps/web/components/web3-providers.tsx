"use client";

/**
 * Minimal wallet provider boundary.
 * Server render and first browser paint stay deterministic (ssr: true on config).
 * No eth_requestAccounts / modal / signature on page load.
 */

import { type ReactNode, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { RainbowKitProvider, lightTheme } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { wagmiConfig } from "../lib/wagmi-config";
import { xLayerTestnet } from "../lib/xlayer-chain";

export function Web3Providers({ children }: { children: ReactNode }) {
  // Stable QueryClient per browser session; avoid sharing across SSR requests.
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Wallet state is local; avoid aggressive refetch that could surface as flicker.
            staleTime: 60_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <WagmiProvider config={wagmiConfig} reconnectOnMount>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          initialChain={xLayerTestnet}
          modalSize="compact"
          theme={lightTheme({
            accentColor: "#1a1a1a",
            accentColorForeground: "#ffffff",
            borderRadius: "medium",
            fontStack: "system",
          })}
          appInfo={{
            appName: "AgentLint",
            learnMoreUrl: undefined,
          }}
        >
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
