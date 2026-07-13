import { describe, expect, it } from "vitest";
import { PaymentError, toPublicPaymentMessage } from "../contracts/errors.js";
import { fingerprintPaymentAuthorization, fingerprintRequestBody } from "../replay/fingerprint.js";
import { encodePaymentSignatureHeader } from "../contracts/headers.js";
import { buildRequestSnapshot } from "../service/payment-application-service.js";

const SENTINEL_SIG = "SENTINEL_PAYMENT_SIGNATURE_RAW_VALUE_ZZZ";
const SENTINEL_AUTH = "SENTINEL_AUTHORIZATION_RAW_VALUE_YYY";
const SENTINEL_API_KEY = "SENTINEL_OKX_API_KEY_XXX";
const SENTINEL_SECRET = "SENTINEL_OKX_SECRET_WWW";
const SENTINEL_PASS = "SENTINEL_OKX_PASSPHRASE_VVV";

describe("payment-specific leakage guards", () => {
  it("authorization fingerprint does not contain raw payload", () => {
    const payload = {
      x402Version: 2,
      payload: { authorization: SENTINEL_AUTH, signature: SENTINEL_SIG },
    };
    const fp = fingerprintPaymentAuthorization(payload);
    expect(fp).not.toContain(SENTINEL_AUTH);
    expect(fp).not.toContain(SENTINEL_SIG);
    expect(fp).toMatch(/^[a-f0-9]{64}$/);
  });

  it("request fingerprint does not echo secrets from body if present", () => {
    const fp = fingerprintRequestBody({
      targetUrl: "https://example.com",
      leak: SENTINEL_SECRET,
    });
    expect(fp).not.toContain(SENTINEL_SECRET);
  });

  it("request snapshot only keeps safe audit fields", () => {
    const snap = buildRequestSnapshot({
      targetUrl: "https://example.com/agent",
      serviceName: "demo",
      PAYMENT_SIGNATURE: SENTINEL_SIG,
      authorization: SENTINEL_AUTH,
      apiKey: SENTINEL_API_KEY,
    });
    expect(snap).toContain("https://example.com/agent");
    expect(snap).not.toContain(SENTINEL_SIG);
    expect(snap).not.toContain(SENTINEL_AUTH);
    expect(snap).not.toContain(SENTINEL_API_KEY);
  });

  it("public payment messages never include credentials or signatures", () => {
    const codes = [
      "PAYMENT_REQUIRED",
      "PAYMENT_VERIFICATION_FAILED",
      "PAYMENT_SETTLEMENT_PENDING",
      "FACILITATOR_UNAVAILABLE",
      "IDEMPOTENCY_KEY_REQUIRED",
    ] as const;
    for (const code of codes) {
      const msg = toPublicPaymentMessage(code);
      expect(msg).not.toContain(SENTINEL_API_KEY);
      expect(msg).not.toContain(SENTINEL_SECRET);
      expect(msg).not.toContain(SENTINEL_PASS);
      expect(msg).not.toContain(SENTINEL_SIG);
    }
  });

  it("PaymentError details must not be used for raw secrets in public path", () => {
    const err = new PaymentError(
      "PAYMENT_INVALID",
      toPublicPaymentMessage("PAYMENT_INVALID"),
      400,
      {
        // Only safe ids allowed in practice
        requirementId: "req_abc",
      },
    );
    const serialized = JSON.stringify(err.details);
    expect(serialized).not.toContain(SENTINEL_SIG);
    expect(serialized).not.toContain(SENTINEL_SECRET);
  });

  it("encoded payment signature header is opaque base64url (test fixture)", () => {
    const header = encodePaymentSignatureHeader({
      x402Version: 2,
      payload: { signature: SENTINEL_SIG },
    });
    // Header itself carries the payload for transport — must not be logged/stored.
    // Assert our storage uses fingerprint instead:
    const fp = fingerprintPaymentAuthorization({
      x402Version: 2,
      payload: { signature: SENTINEL_SIG },
    });
    expect(fp).not.toEqual(header);
    expect(fp).not.toContain(SENTINEL_SIG);
  });
});
