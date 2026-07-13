/**
 * Phase 7 x402 V2 payment domain types.
 * Amounts are always integer base-unit strings (never JS number).
 */

export const X402_PROTOCOL_VERSION = 2 as const;
export const X402_SCHEME_EXACT = "exact" as const;

/** Protected operation types for AgentLint. PRD paywall: paid A2MCP audit creation. */
export type ProtectedOperationType = "asp_audit_create";

/**
 * Application payment intent lifecycle.
 * Only `settled` unlocks the paid resource.
 * Status `manual_review` is a safe terminal for unresolvable settlement without inventing success.
 */
export type PaymentIntentStatus =
  | "required"
  | "verification_pending"
  | "verified"
  | "settlement_pending"
  | "settled"
  | "failed"
  | "expired"
  | "manual_review";

export type PaymentRequirementAccept = {
  scheme: typeof X402_SCHEME_EXACT;
  network: string;
  maxAmountRequired: string;
  asset: string;
  payTo: string;
  resource: string;
  description: string;
  mimeType: string;
  maxTimeoutSeconds: number;
  extra?: Record<string, unknown>;
};

/** Server-generated V2 payment required body (safe public fields only). */
export type PaymentRequiredBody = {
  x402Version: typeof X402_PROTOCOL_VERSION;
  error: "PAYMENT_REQUIRED";
  message: string;
  accepts: PaymentRequirementAccept[];
  resource: string;
  testnet: true;
  networkLabel: string;
  assetSymbol: string;
  amountDisplay: string;
  recipientSummary: string;
  expiresAt: string;
  requirementId: string;
};

export type PaymentPayloadV2 = {
  x402Version: number;
  scheme: string;
  network: string;
  payload: Record<string, unknown>;
  accepted?: {
    scheme?: string;
    network?: string;
    maxAmountRequired?: string;
    asset?: string;
    payTo?: string;
    resource?: string;
  };
};

export type FacilitatorVerifyResult = {
  isValid: boolean;
  invalidReason?: string;
  payer?: string;
};

export type FacilitatorSettleResult = {
  success: boolean;
  pending?: boolean;
  txHash?: string;
  networkId?: string;
  errorReason?: string;
};

export type FacilitatorSettleStatusResult = {
  success: boolean;
  status: "pending" | "success" | "failed" | "unknown";
  txHash?: string;
  networkId?: string;
  errorReason?: string;
};

export type SafePaymentErrorCode =
  | "PAYMENT_REQUIRED"
  | "PAYMENT_DISABLED"
  | "PAYMENT_INVALID"
  | "PAYMENT_EXPIRED"
  | "PAYMENT_REPLAY"
  | "PAYMENT_MISMATCH"
  | "PAYMENT_HEADER_TOO_LARGE"
  | "PAYMENT_MALFORMED"
  | "PAYMENT_VERIFICATION_FAILED"
  | "PAYMENT_SETTLEMENT_FAILED"
  | "PAYMENT_SETTLEMENT_PENDING"
  | "PAYMENT_MANUAL_REVIEW"
  | "FACILITATOR_UNAVAILABLE"
  | "UNSUPPORTED_NETWORK"
  | "X402_CONFIG_INVALID"
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "IDEMPOTENCY_CONFLICT";

export type PaymentIntentRecord = {
  id: string;
  requirementId: string;
  requirementHash: string;
  operationType: ProtectedOperationType;
  resource: string;
  protocolVersion: number;
  scheme: string;
  network: string;
  chainId: number;
  assetAddress: string;
  assetSymbol: string;
  assetDecimals: number;
  amountBaseUnits: string;
  recipient: string;
  status: PaymentIntentStatus;
  authorizationFingerprint: string | null;
  settlementTxHash: string | null;
  idempotencyKeyHash: string | null;
  requestFingerprint: string | null;
  auditId: string | null;
  publicHandle: string | null;
  safeErrorCode: string | null;
  expiresAt: string;
  verifiedAt: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
};
