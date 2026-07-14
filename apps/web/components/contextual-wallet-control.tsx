"use client";

/**
 * Contextual navbar / mobile wallet control.
 * Free / non-paid product pages: product CTA only (handled by SiteHeader).
 * Paid mode: Connect → Switch network → connected account (RainbowKit).
 * Never opens modal on load; never shows private keys or signatures.
 */

import type { ReactNode } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, useSwitchChain } from "wagmi";
import { XLAYER_TESTNET_CHAIN_ID, isXLayerTestnet, shortenAddress } from "../lib/xlayer-chain";

export type ContextualWalletControlProps = {
  /** When false, render product CTA children instead of wallet controls. */
  paidMode: boolean;
  /** Product CTA when not in paid mode (e.g. "Audit an API" link). */
  productCta: ReactNode;
  /** Optional class for full-width mobile layout. */
  fullWidth?: boolean;
  /** Called when mobile menu should close after interaction. */
  onInteract?: () => void;
};

export function ContextualWalletControl({
  paidMode,
  productCta,
  fullWidth = false,
  onInteract,
}: ContextualWalletControlProps) {
  const { isConnected, address, chainId } = useAccount();
  const { switchChain, isPending: switchPending } = useSwitchChain();

  // Hydration-safe: until RainbowKit reports mounted, show product CTA on free path only.
  // On paid path, show a stable "Connect wallet" shell that does not depend on wallet state
  // differing between server HTML and first client paint for connected accounts.
  if (!paidMode) {
    return <>{productCta}</>;
  }

  const widthClass = fullWidth ? "w-full" : "";

  return (
    <ConnectButton.Custom>
      {({ account, chain, openAccountModal, openConnectModal, mounted }) => {
        // Server + first paint: deterministic disconnected shell (no account-dependent HTML).
        // After mount, reflect real wagmi state. Silent reconnect may flip this without popup.
        if (!mounted) {
          return (
            <button
              type="button"
              className={`al-btn al-btn-primary ${widthClass}`.trim()}
              data-testid="navbar-connect-wallet"
              disabled
              aria-busy="true"
            >
              Connect wallet
            </button>
          );
        }

        const connected = Boolean(account) && isConnected && Boolean(address);
        const onXLayer = isXLayerTestnet(chainId ?? chain?.id);
        const unsupported = chain?.unsupported || (connected && !onXLayer);

        if (!connected) {
          return (
            <button
              type="button"
              className={`al-btn al-btn-primary ${widthClass}`.trim()}
              data-testid="navbar-connect-wallet"
              onClick={() => {
                onInteract?.();
                openConnectModal();
              }}
            >
              Connect wallet
            </button>
          );
        }

        if (unsupported || !onXLayer) {
          return (
            <button
              type="button"
              className={`al-btn al-btn-primary ${widthClass}`.trim()}
              data-testid="navbar-switch-network"
              disabled={switchPending}
              onClick={() => {
                onInteract?.();
                if (switchChain) {
                  switchChain({ chainId: XLAYER_TESTNET_CHAIN_ID });
                }
              }}
            >
              Switch to X Layer
            </button>
          );
        }

        const display = account?.displayName || (address ? shortenAddress(address) : "Connected");

        return (
          <button
            type="button"
            className={`al-btn al-btn-secondary ${widthClass}`.trim()}
            data-testid="navbar-connected-account"
            title={address}
            onClick={() => {
              onInteract?.();
              openAccountModal();
            }}
          >
            <span className="inline-flex items-center gap-2">
              <span
                className="inline-block h-2 w-2 rounded-full bg-[var(--al-color-lime)]"
                aria-hidden="true"
              />
              <span className="font-mono text-[0.8125rem]">{display}</span>
              <span className="sr-only">X Layer testnet. Open account menu.</span>
            </span>
          </button>
        );
      }}
    </ConnectButton.Custom>
  );
}
