import type { SafePaymentErrorCode } from "./types.js";

export class PaymentError extends Error {
  readonly code: SafePaymentErrorCode;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: SafePaymentErrorCode,
    message: string,
    httpStatus: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "PaymentError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

/** Map internal failures to public-safe codes (never raw facilitator text). */
export function toPublicPaymentMessage(code: SafePaymentErrorCode): string {
  switch (code) {
    case "PAYMENT_REQUIRED":
      return "Payment is required to run this audit.";
    case "PAYMENT_DISABLED":
      return "Paid audit mode is not enabled.";
    case "PAYMENT_INVALID":
      return "Payment could not be accepted.";
    case "PAYMENT_EXPIRED":
      return "Payment authorization expired. Request a new challenge.";
    case "PAYMENT_REPLAY":
      return "This payment authorization was already used.";
    case "PAYMENT_MISMATCH":
      return "Payment does not match the required network, asset, amount, or recipient.";
    case "PAYMENT_HEADER_TOO_LARGE":
      return "Payment header is too large.";
    case "PAYMENT_MALFORMED":
      return "Payment header is malformed.";
    case "PAYMENT_VERIFICATION_FAILED":
      return "Payment verification failed.";
    case "PAYMENT_SETTLEMENT_FAILED":
      return "Payment settlement failed.";
    case "PAYMENT_SETTLEMENT_PENDING":
      return "Payment settlement is pending confirmation. Do not pay again yet.";
    case "PAYMENT_MANUAL_REVIEW":
      return "Payment settlement could not be confirmed automatically. Do not pay again; contact support with your request id.";
    case "FACILITATOR_UNAVAILABLE":
      return "Payment facilitator is temporarily unavailable.";
    case "UNSUPPORTED_NETWORK":
      return "Configured payment network is not supported.";
    case "X402_CONFIG_INVALID":
      return "Payment configuration is invalid.";
    case "IDEMPOTENCY_KEY_REQUIRED":
      return "Idempotency-Key header is required for paid audit requests.";
    case "IDEMPOTENCY_CONFLICT":
      return "Idempotency key was reused with a different request.";
    default:
      return "Payment could not be completed.";
  }
}
