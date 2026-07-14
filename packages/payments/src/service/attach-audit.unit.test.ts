import { describe, expect, it } from "vitest";
import { InMemoryPaymentIntentStore } from "../testing/in-memory-store.js";

/**
 * Unit-level attach semantics using the in-memory store (mirrors repository CAS fields).
 * Real DB race coverage lives in API integration tests.
 */
describe("attach audit_id + public_handle together", () => {
  function settle(store: InMemoryPaymentIntentStore, id: string) {
    store.casUpdateStatus({
      id,
      fromStatus: "required",
      toStatus: "settlement_pending",
      safeErrorCode: "PAYMENT_SETTLEMENT_PENDING",
    });
    return store.casUpdateStatus({
      id,
      fromStatus: "settlement_pending",
      toStatus: "settled",
      settlementTxHash: "0xabc",
      safeErrorCode: null,
    });
  }

  it("attaches audit_id and public_handle in one update", () => {
    const store = new InMemoryPaymentIntentStore();
    const row = store.create({
      requirementId: "req_attach_1",
      requirementHash: "h",
      operationType: "asp_audit_create",
      resource: "/asp/v1/audit",
      protocolVersion: 2,
      scheme: "exact",
      network: "eip155:1952",
      chainId: 1952,
      assetAddress: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
      assetSymbol: "USDT0",
      assetDecimals: 6,
      amountBaseUnits: "10000",
      recipient: "0x1111111111111111111111111111111111111111",
      priceVersion: "v1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    settle(store, row.id);

    const attached = store.casUpdateStatus({
      id: row.id,
      fromStatus: "settled",
      toStatus: "settled",
      publicHandle: "handle_one",
      auditId: "00000000-0000-0000-0000-0000000000aa",
      safeErrorCode: null,
    });

    expect(attached?.publicHandle).toBe("handle_one");
    expect(attached?.auditId).toBe("00000000-0000-0000-0000-0000000000aa");
    expect(attached?.safeErrorCode).toBeNull();
  });

  it("repairs null auditId when publicHandle already present", () => {
    const store = new InMemoryPaymentIntentStore();
    const row = store.create({
      requirementId: "req_attach_2",
      requirementHash: "h",
      operationType: "asp_audit_create",
      resource: "/asp/v1/audit",
      protocolVersion: 2,
      scheme: "exact",
      network: "eip155:1952",
      chainId: 1952,
      assetAddress: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
      assetSymbol: "USDT0",
      assetDecimals: 6,
      amountBaseUnits: "10000",
      recipient: "0x1111111111111111111111111111111111111111",
      priceVersion: "v1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    settle(store, row.id);
    store.casUpdateStatus({
      id: row.id,
      fromStatus: "settled",
      toStatus: "settled",
      publicHandle: "handle_partial",
      safeErrorCode: "PAYMENT_SETTLEMENT_PENDING",
    });

    const repaired = store.casUpdateStatus({
      id: row.id,
      fromStatus: "settled",
      toStatus: "settled",
      publicHandle: "handle_partial",
      auditId: "00000000-0000-0000-0000-0000000000bb",
      safeErrorCode: null,
    });

    expect(repaired?.publicHandle).toBe("handle_partial");
    expect(repaired?.auditId).toBe("00000000-0000-0000-0000-0000000000bb");
    expect(repaired?.safeErrorCode).toBeNull();
  });

  it("same audit re-attach is idempotent; does not wipe fields", () => {
    const store = new InMemoryPaymentIntentStore();
    const row = store.create({
      requirementId: "req_attach_3",
      requirementHash: "h",
      operationType: "asp_audit_create",
      resource: "/asp/v1/audit",
      protocolVersion: 2,
      scheme: "exact",
      network: "eip155:1952",
      chainId: 1952,
      assetAddress: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
      assetSymbol: "USDT0",
      assetDecimals: 6,
      amountBaseUnits: "10000",
      recipient: "0x1111111111111111111111111111111111111111",
      priceVersion: "v1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    settle(store, row.id);
    store.casUpdateStatus({
      id: row.id,
      fromStatus: "settled",
      toStatus: "settled",
      publicHandle: "handle_idem",
      auditId: "00000000-0000-0000-0000-0000000000cc",
    });
    const again = store.casUpdateStatus({
      id: row.id,
      fromStatus: "settled",
      toStatus: "settled",
      publicHandle: "handle_idem",
      auditId: "00000000-0000-0000-0000-0000000000cc",
    });
    expect(again?.auditId).toBe("00000000-0000-0000-0000-0000000000cc");
    expect(again?.publicHandle).toBe("handle_idem");
  });

  it("clears stale PAYMENT_SETTLEMENT_PENDING on settled transition", () => {
    const store = new InMemoryPaymentIntentStore();
    const row = store.create({
      requirementId: "req_attach_4",
      requirementHash: "h",
      operationType: "asp_audit_create",
      resource: "/asp/v1/audit",
      protocolVersion: 2,
      scheme: "exact",
      network: "eip155:1952",
      chainId: 1952,
      assetAddress: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
      assetSymbol: "USDT0",
      assetDecimals: 6,
      amountBaseUnits: "10000",
      recipient: "0x1111111111111111111111111111111111111111",
      priceVersion: "v1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    store.casUpdateStatus({
      id: row.id,
      fromStatus: "required",
      toStatus: "settlement_pending",
      safeErrorCode: "PAYMENT_SETTLEMENT_PENDING",
    });
    const settled = store.casUpdateStatus({
      id: row.id,
      fromStatus: "settlement_pending",
      toStatus: "settled",
      settlementTxHash: "0xdef",
      safeErrorCode: null,
    });
    expect(settled?.status).toBe("settled");
    expect(settled?.safeErrorCode).toBeNull();
  });
});
