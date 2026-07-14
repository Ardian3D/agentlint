import { describe, expect, it, vi, beforeEach } from "vitest";
import { mapPaidError } from "./paid-audit-flow";
import { ApiClientError } from "./api-client";

describe("paid audit flow helpers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("maps settlement pending without asking to pay again", () => {
    const r = mapPaidError(
      new ApiClientError(202, "PAYMENT_SETTLEMENT_PENDING", "Do not pay again yet.", {
        requirementId: "req_restore_1",
      }),
    );
    expect(r.kind).toBe("settlement_pending");
    if (r.kind === "settlement_pending") {
      expect(r.message.toLowerCase()).toMatch(/do not pay again|pending/);
      expect(r.requirementId).toBe("req_restore_1");
    }
  });

  it("maps user reject signature", () => {
    const r = mapPaidError(new Error("User rejected the request"));
    expect(r.kind).toBe("error");
    if (r.kind === "error") {
      expect(r.state).toBe("rejected");
    }
  });

  it("maps 402 challenge without raw signature fields", () => {
    const r = mapPaidError(
      new ApiClientError(402, "PAYMENT_REQUIRED", "Payment required", {
        testnet: true,
        networkLabel: "X Layer testnet",
        assetSymbol: "USDT0",
        amountDisplay: "0.01 USDT0",
        recipientSummary: "0x1111…1111",
        expiresAt: new Date().toISOString(),
        requirementId: "req_1",
        accepts: [],
        resource: "/asp/v1/audit",
      }),
    );
    expect(r.kind).toBe("challenge");
    if (r.kind === "challenge") {
      const s = JSON.stringify(r.challenge);
      expect(s).not.toMatch(/PAYMENT-SIGNATURE|private_key|seed/i);
    }
  });

  it("maps facilitator unavailable", () => {
    const r = mapPaidError(
      new ApiClientError(503, "FACILITATOR_UNAVAILABLE", "temporarily unavailable"),
    );
    expect(r.kind).toBe("error");
    if (r.kind === "error") expect(r.state).toBe("facilitator_unavailable");
  });

  it("maps BigInt serialization failure to safe copy without raw payload", () => {
    const r = mapPaidError(new Error("Do not know how to serialize a BigInt"));
    expect(r.kind).toBe("error");
    if (r.kind === "error") {
      expect(r.state).toBe("failed_before_submission");
      expect(r.message).toMatch(/prepare the payment authorization/i);
      expect(r.message).not.toMatch(/BigInt|signature|0x[a-f0-9]{40}/i);
      expect(r.code).toBe("PAYMENT_AUTHORIZATION_SERIALIZE_FAILED");
    }
  });

  it("maps Unknown encoding base64url to pre-submission safe copy", () => {
    const r = mapPaidError(new TypeError("Unknown encoding: base64url"));
    expect(r.kind).toBe("error");
    if (r.kind === "error") {
      expect(r.state).toBe("failed_before_submission");
      expect(r.message).toBe(
        "We couldn’t prepare the payment authorization. No payment was submitted.",
      );
      expect(r.message).not.toMatch(/base64url|Buffer|stack/i);
    }
  });

  it("maps IDEMPOTENCY_CONFLICT to pre-submission reset path (no Try payment again copy)", () => {
    const r = mapPaidError(
      new ApiClientError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency key was reused with a different request.",
      ),
    );
    expect(r.kind).toBe("error");
    if (r.kind === "error") {
      expect(r.state).toBe("failed_before_submission");
      expect(r.code).toBe("IDEMPOTENCY_CONFLICT");
      expect(r.message).toMatch(/audit details changed|new payment session/i);
      expect(r.message).not.toMatch(/Try payment again/i);
    }
  });
});
