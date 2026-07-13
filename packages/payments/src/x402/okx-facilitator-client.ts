/**
 * Official OKX hosted facilitator client factory.
 * ONLY place in monorepo (besides compile-only spike) allowed to import @okxweb3/x402-core for runtime facilitator use.
 *
 * Automated tests never construct the real client with network — they inject FacilitatorTransport.
 */

import { OKXFacilitatorClient } from "@okxweb3/x402-core";
import type { X402RuntimeConfig } from "../config/x402-config.js";

/** Minimal official client surface used by FacilitatorAdapter. */
export type OfficialOkxFacilitatorClient = {
  verify(
    payload: unknown,
    requirements: unknown,
  ): Promise<{ isValid: boolean; invalidReason?: string; payer?: string }>;
  settle(
    payload: unknown,
    requirements: unknown,
  ): Promise<{
    success: boolean;
    status?: "pending" | "success" | "timeout";
    errorReason?: string;
    transaction?: string;
    network?: string;
  }>;
  getSettleStatus(txHash: string): Promise<{
    success: boolean;
    status?: "pending" | "success" | "failed";
    errorReason?: string;
    transaction?: string;
    network?: string;
  }>;
};

export type OkxClientFactory = (config: X402RuntimeConfig) => OfficialOkxFacilitatorClient;

/**
 * Production factory — constructs official OKXFacilitatorClient with HMAC credentials.
 * Credentials are passed only into the official client; never logged here.
 */
export function createOfficialOkxFacilitatorClient(
  config: X402RuntimeConfig,
): OfficialOkxFacilitatorClient {
  if (!config.okxApiKey || !config.okxSecretKey || !config.okxPassphrase) {
    throw new Error(
      "OKX facilitator credentials missing (OKX_API_KEY / OKX_API_SECRET / OKX_API_PASSPHRASE)",
    );
  }
  const client = new OKXFacilitatorClient({
    apiKey: config.okxApiKey,
    secretKey: config.okxSecretKey,
    passphrase: config.okxPassphrase,
    baseUrl: config.facilitatorUrl,
    syncSettle: config.confirmationPolicy === "sync",
  });
  return client as unknown as OfficialOkxFacilitatorClient;
}

export function hasOkxCredentials(config: X402RuntimeConfig): boolean {
  return Boolean(config.okxApiKey && config.okxSecretKey && config.okxPassphrase);
}
