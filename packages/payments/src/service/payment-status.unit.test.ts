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
      publicHandle: "opaque_handle",
      statusUrl: "/audits/opaque_handle",
      reportUrl: "/reports/opaque_handle",
    };
    const keys = Object.keys(dto).sort();
    expect(keys).toEqual(
      [
        "auditReady",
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
  });
});
