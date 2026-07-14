import { describe, expect, it, vi } from "vitest";
import { DEFAULT_X402_EXPLORER_TX_BASE_URL } from "../config/explorer.js";
import { buildPublicPaymentProof, type PaymentProofSource } from "./payment-proof.js";

const VALID_TX = "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

function intent(partial: Partial<PaymentProofSource> = {}): PaymentProofSource {
  return {
    requirementId: "req_testproof01",
    status: "settled",
    assetSymbol: "USDT0",
    assetDecimals: 6,
    amountBaseUnits: "10000",
    recipient: "0x1111111111111111111111111111111111111111",
    settlementTxHash: VALID_TX,
    ...partial,
  };
}

const cfg = {
  explorerTxBaseUrl: DEFAULT_X402_EXPLORER_TX_BASE_URL,
  assetSymbol: "USDT0",
  assetDecimals: 6,
};

describe("buildPublicPaymentProof", () => {
  it("settled payment with valid tx hash returns explorer URL on testnet path", () => {
    const proof = buildPublicPaymentProof(intent({}), cfg);
    expect(proof).not.toBeNull();
    expect(proof!.status).toBe("settled");
    expect(proof!.testnet).toBe(true);
    expect(proof!.networkLabel).toBe("X Layer testnet");
    expect(proof!.assetSymbol).toBe("USD₮0");
    expect(proof!.amountDisplay).toContain("0.01");
    expect(proof!.recipientSummary).toMatch(/^0x1111…1111$/);
    expect(proof!.txHashDisplay).toMatch(/^0xabcd…6789$/);
    expect(proof!.explorerUrl).toBe(`https://www.oklink.com/x-layer-testnet/tx/${VALID_TX}`);
    expect(proof!.explorerUrl).toContain("x-layer-testnet");
    expect(proof!.explorerUrl).not.toContain("mainnet");
  });

  it("does not expose internal IDs or raw payment secrets", () => {
    const proof = buildPublicPaymentProof(intent({}), cfg)!;
    const keys = Object.keys(proof).sort();
    expect(keys).toEqual(
      [
        "amountDisplay",
        "assetSymbol",
        "explorerUrl",
        "networkLabel",
        "recipientSummary",
        "schemaVersion",
        "status",
        "testnet",
        "txHashDisplay",
      ].sort(),
    );
    expect(proof).not.toHaveProperty("intentId");
    expect(proof).not.toHaveProperty("auditId");
    expect(proof).not.toHaveProperty("settlementTxHash");
    expect(proof).not.toHaveProperty("authorizationFingerprint");
    expect(proof).not.toHaveProperty("requirementHash");
    // Full hash only inside allowlisted explorer URL, never as a free-standing secret field.
    expect(JSON.stringify(proof)).not.toMatch(/"settlementTxHash"/);
  });

  it("pending/verified payment has no proof (no explorer link)", () => {
    expect(buildPublicPaymentProof(intent({ status: "required" }), cfg)).toBeNull();
    expect(buildPublicPaymentProof(intent({ status: "verified" }), cfg)).toBeNull();
    expect(buildPublicPaymentProof(intent({ status: "settlement_pending" }), cfg)).toBeNull();
  });

  it("settled without valid tx hash still confirms but omits explorer", () => {
    const log = vi.fn();
    const proof = buildPublicPaymentProof(intent({ settlementTxHash: "0xbad" }), cfg, { log });
    expect(proof).not.toBeNull();
    expect(proof!.status).toBe("settled");
    expect(proof!.explorerUrl).toBeNull();
    expect(proof!.txHashDisplay).toBeNull();
    expect(log).toHaveBeenCalledWith(
      "SETTLEMENT_TX_UNAVAILABLE",
      expect.objectContaining({ hasTxField: true }),
    );
  });

  it("invalid full hash is not exposed as explorer link", () => {
    const proof = buildPublicPaymentProof(intent({ settlementTxHash: "0x" + "g".repeat(64) }), cfg);
    expect(proof!.explorerUrl).toBeNull();
  });
});
