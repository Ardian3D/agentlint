import { describe, expect, it } from "vitest";
import {
  isValidRequirementId,
  type PublicPaymentStatusView,
} from "./payment-application-service.js";

describe("public payment status helpers", () => {
  it("validates requirement id strictly", () => {
    expect(isValidRequirementId("req_abc123XYZ")).toBe(true);
    expect(isValidRequirementId("req_")).toBe(false);
    expect(isValidRequirementId("bad")).toBe(false);
    expect(isValidRequirementId("req has space")).toBe(false);
  });

  it("status DTO shape has no internal fields", () => {
    const dto: PublicPaymentStatusView = {
      schemaVersion: "payment-status-v1",
      requirementStatus: "settled",
      paymentStatus: "settled",
      testnet: true,
      safeErrorCode: null,
      settlementPending: false,
      auditReady: true,
      publicHandle: "opaque_handle_abc12",
      statusUrl: "/audits/opaque_handle_abc12",
      // reportUrl is null until ASP route confirms reportReady.
      reportUrl: null,
      paymentProof: {
        schemaVersion: "payment-proof-v1",
        status: "settled",
        networkLabel: "X Layer testnet",
        testnet: true,
        assetSymbol: "USD₮0",
        amountDisplay: "0.01 USD₮0",
        recipientSummary: "0x1111…1111",
        txHashDisplay: "0xabcd…6789",
        explorerUrl:
          "https://www.oklink.com/x-layer-testnet/tx/0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
      },
    };
    const keys = Object.keys(dto).sort();
    expect(keys).toEqual(
      [
        "auditReady",
        "paymentProof",
        "paymentStatus",
        "publicHandle",
        "reportUrl",
        "requirementStatus",
        "safeErrorCode",
        "schemaVersion",
        "settlementPending",
        "statusUrl",
        "testnet",
      ].sort(),
    );
    expect(keys).not.toContain("intentId");
    expect(keys).not.toContain("auditId");
    expect(keys).not.toContain("settlementTxHash");
    expect(keys).not.toContain("authorizationFingerprint");
    expect(dto.paymentProof?.explorerUrl).toContain("x-layer-testnet/tx/");
    expect(JSON.stringify(dto)).not.toMatch(/authorizationFingerprint|intentId|auditId/);
  });
});
