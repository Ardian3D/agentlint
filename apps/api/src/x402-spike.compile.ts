/**
 * Phase 1 x402 compatibility spike — compile-only probe.
 *
 * This file must not be imported by server.ts or any production route.
 * It verifies that official OKX x402 packages resolve under TypeScript.
 *
 * DO NOT invent header names, middleware options, or payload shapes.
 * Payment routes are deferred to Phase 7.
 */

import {
  paymentMiddleware,
  x402ResourceServer,
  ExpressAdapter,
} from "@okxweb3/x402-express";
import { OKXFacilitatorClient, x402Version } from "@okxweb3/x402-core";
import { ExactEvmScheme } from "@okxweb3/x402-evm";
import { ExactEvmScheme as ExactEvmSchemeFromExactServer } from "@okxweb3/x402-evm/exact/server";

/** Compile-time retention of verified official exports (no runtime payment use). */
export const X402_SPIKE_VERIFIED_EXPORTS = {
  paymentMiddleware,
  x402ResourceServer,
  ExpressAdapter,
  OKXFacilitatorClient,
  x402Version,
  ExactEvmScheme,
  ExactEvmSchemeFromExactServer,
} as const;

export const X402_SPIKE_NOTE =
  "x402 payment routes are not implemented in Phase 1. See docs/internal/X402_COMPATIBILITY_SPIKE.md";
