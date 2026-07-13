import type { FacilitatorTransport } from "../x402/facilitator-adapter.js";
import type {
  FacilitatorSettleResult,
  FacilitatorVerifyResult,
  PaymentPayloadV2,
} from "../contracts/types.js";
import { sha256Hex } from "../replay/fingerprint.js";

export type MockFacilitatorBehavior =
  | { mode: "success"; settlePendingFirst?: boolean }
  | { mode: "invalid_signature" }
  | { mode: "verify_timeout" }
  | { mode: "settle_failure" }
  | { mode: "settle_pending" }
  | { mode: "rate_limit_then_success"; failCount?: number }
  | { mode: "unavailable" };

/**
 * In-memory facilitator for automated tests and fixtures.
 * Never contacts the internet.
 */
export type MockSettleStatusMode = "success" | "failed" | "pending" | "unavailable";

export function createMockFacilitatorTransport(
  behavior: MockFacilitatorBehavior = { mode: "success" },
  options?: { settleStatusMode?: MockSettleStatusMode },
): FacilitatorTransport & {
  calls: { verify: number; settle: number; getSettleStatus: number };
  setSettleStatusMode: (mode: MockSettleStatusMode) => void;
} {
  const calls = { verify: 0, settle: 0, getSettleStatus: 0 };
  let rateLimitRemaining =
    behavior.mode === "rate_limit_then_success" ? (behavior.failCount ?? 1) : 0;
  let settleStatusMode: MockSettleStatusMode = options?.settleStatusMode ?? "success";

  return {
    calls,
    setSettleStatusMode(mode) {
      settleStatusMode = mode;
    },
    async verify(input: { payload: PaymentPayloadV2 }): Promise<FacilitatorVerifyResult> {
      calls.verify += 1;
      if (behavior.mode === "unavailable") {
        throw new Error("network down");
      }
      if (behavior.mode === "verify_timeout") {
        await new Promise((r) => setTimeout(r, 50));
        throw new Error("timeout");
      }
      if (behavior.mode === "rate_limit_then_success" && rateLimitRemaining > 0) {
        rateLimitRemaining -= 1;
        const err = new Error("429");
        throw err;
      }
      if (behavior.mode === "invalid_signature") {
        return { isValid: false, invalidReason: "invalid_signature" };
      }
      // success / settle_* paths
      const marker = (input.payload.payload as { invalid?: boolean } | undefined)?.invalid;
      if (marker) {
        return { isValid: false, invalidReason: "invalid_signature" };
      }
      return { isValid: true, payer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };
    },
    async settle(input: { payload: PaymentPayloadV2 }): Promise<FacilitatorSettleResult> {
      calls.settle += 1;
      if (behavior.mode === "unavailable") {
        throw new Error("network down");
      }
      if (behavior.mode === "settle_failure") {
        return { success: false, errorReason: "settle_failed" };
      }
      if (behavior.mode === "settle_pending") {
        return {
          success: false,
          pending: true,
          txHash: `0x${sha256Hex(JSON.stringify(input.payload)).slice(0, 64)}`,
        };
      }
      if (behavior.mode === "success" && behavior.settlePendingFirst && calls.settle === 1) {
        return {
          success: false,
          pending: true,
          txHash: `0x${sha256Hex("pending").slice(0, 64)}`,
        };
      }
      return {
        success: true,
        txHash: `0x${sha256Hex(JSON.stringify(input.payload) + String(calls.settle)).slice(0, 64)}`,
        networkId: "eip155:1952",
      };
    },
    async getSettleStatus(txHash: string) {
      calls.getSettleStatus += 1;
      if (settleStatusMode === "unavailable") {
        throw new Error("network down");
      }
      if (settleStatusMode === "failed") {
        return { success: false, status: "failed" as const, txHash };
      }
      if (settleStatusMode === "pending") {
        return { success: false, status: "pending" as const, txHash };
      }
      return { success: true, status: "success" as const, txHash };
    },
  };
}
