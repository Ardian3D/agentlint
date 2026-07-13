import type { X402RuntimeConfig } from "../config/x402-config.js";
import type { PaymentPayloadV2 } from "../contracts/types.js";
import { PaymentError } from "../contracts/errors.js";

function normAddr(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * Bind client payment payload fields to server-authoritative requirements.
 * Does not trust client amount/network/asset/recipient overrides.
 */
export function assertPaymentBindings(params: {
  payload: PaymentPayloadV2;
  config: X402RuntimeConfig;
  resource: string;
  amountBaseUnits: string;
  expiresAt: Date;
  now?: Date;
}): void {
  const { payload, config, resource, amountBaseUnits } = params;
  const now = params.now ?? new Date();

  if (payload.x402Version !== 2) {
    throw new PaymentError("PAYMENT_INVALID", "Unsupported x402 version.", 400);
  }
  if (payload.scheme && payload.scheme !== "exact") {
    throw new PaymentError("PAYMENT_MISMATCH", "Unsupported payment scheme.", 400);
  }
  if (payload.network && payload.network !== config.network) {
    throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment network.", 400);
  }

  const accepted = payload.accepted;
  if (accepted) {
    if (accepted.network && accepted.network !== config.network) {
      throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment network.", 400);
    }
    if (accepted.scheme && accepted.scheme !== "exact") {
      throw new PaymentError("PAYMENT_MISMATCH", "Unsupported payment scheme.", 400);
    }
    if (accepted.asset && normAddr(accepted.asset) !== config.assetAddress) {
      throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment asset.", 400);
    }
    if (accepted.payTo && normAddr(accepted.payTo) !== config.payTo) {
      throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment recipient.", 400);
    }
    if (
      accepted.maxAmountRequired !== undefined &&
      String(accepted.maxAmountRequired) !== amountBaseUnits
    ) {
      throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment amount.", 400);
    }
    if (accepted.resource && accepted.resource !== resource) {
      throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment resource.", 400);
    }
  }

  // Nested payload fields (EIP-3009 / Permit2) when present
  const inner = payload.payload ?? {};
  const auth = (inner.authorization ?? inner) as Record<string, unknown>;
  if (typeof auth.to === "string" && normAddr(auth.to) !== config.payTo) {
    throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment recipient.", 400);
  }
  if (typeof auth.value === "string" && auth.value !== amountBaseUnits) {
    throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment amount.", 400);
  }
  if (typeof auth.value === "number") {
    throw new PaymentError("PAYMENT_MALFORMED", "Amount must not be a floating JSON number.", 400);
  }
  if (typeof inner.asset === "string" && normAddr(String(inner.asset)) !== config.assetAddress) {
    throw new PaymentError("PAYMENT_MISMATCH", "Wrong payment asset.", 400);
  }

  if (now.getTime() > params.expiresAt.getTime()) {
    throw new PaymentError("PAYMENT_EXPIRED", "Payment requirement expired.", 402);
  }
}
