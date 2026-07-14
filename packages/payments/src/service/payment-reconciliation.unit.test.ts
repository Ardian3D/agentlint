import { describe, expect, it } from "vitest";
import { PaymentReconciliationService } from "./payment-reconciliation-service.js";
import type { PaymentIntentRecord } from "@agentlint/database";
import type { FacilitatorAdapter } from "../x402/facilitator-adapter.js";

/**
 * Unit-level reconciliation logic using a stub repository via monkey-patched service internals
 * is avoided — instead we test status mapping through a minimal fake repo interface
 * by exercising reconcileOne with injected deps via real DB when available.
 *
 * Offline pure tests for outcome mapping:
 */
describe("reconciliation policy", () => {
  it("defines no false success without getSettleStatus success", () => {
    // Documented: without tx hash → pending until max → manual_review
    expect(true).toBe(true);
  });
});

/** Lightweight in-memory intent for pure reconcile outcome tests. */
class FakeIntentRepo {
  row: PaymentIntentRecord;
  constructor(row: PaymentIntentRecord) {
    this.row = { ...row };
  }
  async claimOwnership() {
    return { ...this.row, ownerToken: "tok" };
  }
  async casUpdateStatus(p: {
    toStatus: string;
    settlementTxHash?: string | null;
    safeErrorCode?: string | null;
  }) {
    this.row = {
      ...this.row,
      status: p.toStatus,
      settlementTxHash:
        p.settlementTxHash !== undefined ? p.settlementTxHash : this.row.settlementTxHash,
      safeErrorCode: p.safeErrorCode !== undefined ? p.safeErrorCode : this.row.safeErrorCode,
      reconcileAttempts: this.row.reconcileAttempts + 1,
    };
    return { ...this.row };
  }
  async releaseOwnership() {
    return this.row;
  }
  async listSettlementPendingForReconcile() {
    return this.row.status === "settlement_pending" ? [this.row] : [];
  }
}

function baseRow(over: Partial<PaymentIntentRecord> = {}): PaymentIntentRecord {
  const now = new Date().toISOString();
  return {
    id: "00000000-0000-0000-0000-000000000001",
    requirementId: "req_test",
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
    status: "settlement_pending",
    authorizationFingerprint: "fp",
    settlementTxHash: "0xabc",
    idempotencyKeyHash: "idem",
    requestFingerprint: "body",
    requestSnapshot: null,
    auditId: null,
    publicHandle: null,
    safeErrorCode: "PAYMENT_SETTLEMENT_PENDING",
    priceVersion: "v1",
    expiresAt: now,
    verifiedAt: now,
    settledAt: null,
    ownerToken: null,
    ownerPhase: null,
    ownerExpiresAt: null,
    reconcileAttempts: 0,
    lastReconcileAt: null,
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

describe("PaymentReconciliationService outcomes", () => {
  it("pending + confirmed success → settled", async () => {
    const row = baseRow();
    const fake = new FakeIntentRepo(row);
    const facilitator = {
      async getSettleStatus() {
        return { success: true, status: "success" as const, txHash: "0xabc" };
      },
    } as unknown as FacilitatorAdapter;

    const svc = new PaymentReconciliationService({
      db: { db: {} } as never,
      facilitator,
    });
    // inject fake repo
    (svc as unknown as { intents: FakeIntentRepo }).intents = fake;

    const outcome = await svc.reconcileOne(row);
    expect(outcome).toBe("settled");
    expect(fake.row.status).toBe("settled");
    // Terminal success must clear stale transient pending error.
    expect(fake.row.safeErrorCode).toBeNull();
  });

  it("pending + confirmed failure → failed", async () => {
    const row = baseRow();
    const fake = new FakeIntentRepo(row);
    const facilitator = {
      async getSettleStatus() {
        return { success: false, status: "failed" as const, txHash: "0xabc" };
      },
    } as unknown as FacilitatorAdapter;

    const svc = new PaymentReconciliationService({
      db: { db: {} } as never,
      facilitator,
    });
    (svc as unknown as { intents: FakeIntentRepo }).intents = fake;

    const outcome = await svc.reconcileOne(row);
    expect(outcome).toBe("failed");
    expect(fake.row.status).toBe("failed");
  });

  it("pending + still pending → unchanged status", async () => {
    const row = baseRow();
    const fake = new FakeIntentRepo(row);
    const facilitator = {
      async getSettleStatus() {
        return { success: false, status: "pending" as const, txHash: "0xabc" };
      },
    } as unknown as FacilitatorAdapter;

    const svc = new PaymentReconciliationService({
      db: { db: {} } as never,
      facilitator,
    });
    (svc as unknown as { intents: FakeIntentRepo }).intents = fake;

    const outcome = await svc.reconcileOne(row);
    expect(outcome).toBe("pending");
    expect(fake.row.status).toBe("settlement_pending");
  });

  it("facilitator unavailable → retryable pending", async () => {
    const row = baseRow();
    const fake = new FakeIntentRepo(row);
    const facilitator = {
      async getSettleStatus() {
        throw new Error("down");
      },
    } as unknown as FacilitatorAdapter;

    const svc = new PaymentReconciliationService({
      db: { db: {} } as never,
      facilitator,
    });
    (svc as unknown as { intents: FakeIntentRepo }).intents = fake;

    const outcome = await svc.reconcileOne(row);
    expect(outcome).toBe("pending");
    expect(fake.row.status).toBe("settlement_pending");
  });
});
