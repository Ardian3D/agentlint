import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import {
  clearPaymentRestoreMeta,
  isTerminalPaymentStatus,
  isValidStoredRequirementId,
  loadPaymentRestoreMeta,
  mapPaymentStatusToUi,
  nextPaymentStatusPollDelay,
  PAYMENT_RESTORE_STORAGE_KEY,
  PAYMENT_STATUS_POLL_MAX_ATTEMPTS,
  savePaymentRestoreMeta,
  shouldHidePaymentCta,
} from "./payment-restoration";

describe("payment restoration metadata", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validates requirement id shape", () => {
    expect(isValidStoredRequirementId("req_BtTJaOlkA9r5abc")).toBe(true);
    expect(isValidStoredRequirementId("not-a-req")).toBe(false);
    expect(isValidStoredRequirementId("")).toBe(false);
  });

  it("stores only safe restore metadata (no signature fields)", () => {
    savePaymentRestoreMeta({
      requirementId: "req_BtTJaOlkA9r5abc",
      targetDisplay: "example.com/agent",
    });
    const raw = store.get(PAYMENT_RESTORE_STORAGE_KEY)!;
    expect(raw).not.toMatch(/PAYMENT-SIGNATURE|signature|authorization|wallet|facilitator|apiKey/i);
    const meta = loadPaymentRestoreMeta();
    expect(meta?.requirementId).toBe("req_BtTJaOlkA9r5abc");
    expect(meta?.mode).toBe("paid");
    expect(meta?.targetDisplay).toBe("example.com/agent");
  });

  it("rejects restore blobs that include secret-bearing keys", () => {
    store.set(
      PAYMENT_RESTORE_STORAGE_KEY,
      JSON.stringify({
        requirementId: "req_BtTJaOlkA9r5abc",
        mode: "paid",
        signature: "0xdead",
        savedAt: new Date().toISOString(),
      }),
    );
    expect(loadPaymentRestoreMeta()).toBeNull();
  });

  it("clears restore metadata", () => {
    savePaymentRestoreMeta({ requirementId: "req_BtTJaOlkA9r5abc" });
    clearPaymentRestoreMeta();
    expect(loadPaymentRestoreMeta()).toBeNull();
  });
});

describe("payment status → UI mapping", () => {
  it("keeps settlement_pending as warning copy", () => {
    const m = mapPaymentStatusToUi({
      paymentStatus: "settlement_pending",
      settlementPending: true,
      auditReady: false,
      publicHandle: null,
      auditStatus: null,
    });
    expect(m.uiState).toBe("settlement_pending");
    expect(m.navigateTo).toBeNull();
    expect(m.message).toMatch(/still being confirmed/i);
    expect(m.clearPendingError).toBe(false);
  });

  it("settled without handle → confirmed starting (no navigate yet, keep polling)", () => {
    const m = mapPaymentStatusToUi({
      paymentStatus: "settled",
      settlementPending: false,
      auditReady: false,
      publicHandle: null,
      auditStatus: null,
    });
    expect(m.uiState).toBe("settled");
    expect(m.clearPendingError).toBe(true);
    expect(m.message).toMatch(/Payment confirmed/i);
    expect(m.navigateTo).toBeNull();
    expect(m.keepPolling).toBe(true);
  });

  it("settled + processing audit navigates to audit status", () => {
    const m = mapPaymentStatusToUi({
      paymentStatus: "settled",
      settlementPending: false,
      auditReady: true,
      publicHandle: "opaque_handle_abc",
      auditStatus: "processing",
    });
    expect(m.uiState).toBe("starting_audit");
    expect(m.navigateTo).toBe("audit");
    expect(m.message).toMatch(/in progress/i);
    expect(m.clearPendingError).toBe(true);
    expect(m.keepPolling).toBe(false);
  });

  it("settled + completed with reportUrl navigates to report", () => {
    const m = mapPaymentStatusToUi({
      paymentStatus: "settled",
      settlementPending: false,
      auditReady: true,
      publicHandle: "opaque_handle_xyz",
      auditStatus: "completed",
      reportUrl: "/reports/opaque_handle_xyz",
    });
    expect(m.uiState).toBe("completed");
    expect(m.navigateTo).toBe("report");
    expect(m.message).toMatch(/report is ready/i);
  });

  it("settled + completed without reportUrl navigates to audit status", () => {
    const m = mapPaymentStatusToUi({
      paymentStatus: "settled",
      settlementPending: false,
      auditReady: true,
      publicHandle: "opaque_handle_xyz",
      auditStatus: "completed",
    });
    expect(m.uiState).toBe("completed");
    expect(m.navigateTo).toBe("audit");
  });

  it("terminal payment statuses are recognized", () => {
    expect(isTerminalPaymentStatus("settled")).toBe(true);
    expect(isTerminalPaymentStatus("failed")).toBe(true);
    expect(isTerminalPaymentStatus("settlement_pending")).toBe(false);
  });

  it("bounded backoff grows then caps", () => {
    const d0 = nextPaymentStatusPollDelay(0);
    const d5 = nextPaymentStatusPollDelay(5);
    const d20 = nextPaymentStatusPollDelay(20);
    expect(d5).toBeGreaterThan(d0);
    expect(d20).toBeLessThanOrEqual(8_000);
    expect(PAYMENT_STATUS_POLL_MAX_ATTEMPTS).toBeGreaterThan(5);
  });

  it("historical 202 later becomes settled mapping (poll observes settled)", () => {
    // Simulate: first poll still pending, second poll settled+completed.
    const first = mapPaymentStatusToUi({
      paymentStatus: "settlement_pending",
      settlementPending: true,
      auditReady: false,
      publicHandle: null,
      auditStatus: null,
    });
    expect(first.uiState).toBe("settlement_pending");

    const second = mapPaymentStatusToUi({
      paymentStatus: "settled",
      settlementPending: false,
      auditReady: true,
      publicHandle: "handle_done_xxxx01",
      auditStatus: "completed",
      reportUrl: "/reports/handle_done_xxxx01",
    });
    expect(second.uiState).toBe("completed");
    expect(second.navigateTo).toBe("report");
    expect(second.clearPendingError).toBe(true);
  });

  it("hides payment CTA after authorization / settle / audit handoff", () => {
    expect(shouldHidePaymentCta("awaiting_signature", false)).toBe(true);
    expect(shouldHidePaymentCta("verifying", false)).toBe(true);
    expect(shouldHidePaymentCta("settlement_pending", false)).toBe(true);
    expect(shouldHidePaymentCta("settled", false)).toBe(true);
    expect(shouldHidePaymentCta("starting_audit", false)).toBe(true);
    expect(shouldHidePaymentCta("completed", false)).toBe(true);
    expect(shouldHidePaymentCta("idle", false)).toBe(false);
    expect(shouldHidePaymentCta("idle", true)).toBe(true);
  });
});
