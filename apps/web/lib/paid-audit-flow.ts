/**
 * Browser paid ASP flow helpers — no credentials, no raw signature logging.
 * Wallet connect/switch: wagmi + RainbowKit.
 * Authorization: official ExactEvmScheme via @agentlint/payments/browser.
 */

import { buildOfficialPaymentAuthorization, type BuyerSigner } from "@agentlint/payments/browser";
import {
  ApiClientError,
  createPaidAudit,
  type CreateAuditRequest,
  type CreateAuditResponse,
  type PaymentChallengeDetails,
} from "./api-client";
import { isXLayerTestnet } from "./xlayer-chain";

export type PaidFlowState =
  | "idle"
  | "payment_required"
  | "wallet_unsupported"
  | "wrong_chain"
  | "preparing"
  | "awaiting_signature"
  | "preparing_authorization"
  | "verifying"
  | "settling"
  | "settlement_pending"
  | "paid"
  | "expired"
  | "rejected"
  | "facilitator_unavailable"
  | "payment_failed"
  | "failed_before_submission"
  | "failed_after_submission"
  | "audit_starting"
  | "locked";

export type PaidFlowResult =
  | { kind: "challenge"; challenge: PaymentChallengeDetails; paymentRequiredHeader?: string }
  | { kind: "accepted"; response: CreateAuditResponse }
  | { kind: "settlement_pending"; message: string; requirementId?: string }
  | { kind: "error"; state: PaidFlowState; message: string; code?: string };

function challengeFromError(err: ApiClientError): PaymentChallengeDetails | null {
  const d = err.details as Record<string, unknown> | null;
  if (!d || err.status !== 402) return null;
  if (
    typeof d.requirementId === "string" &&
    typeof d.networkLabel === "string" &&
    typeof d.assetSymbol === "string" &&
    typeof d.amountDisplay === "string" &&
    typeof d.recipientSummary === "string" &&
    typeof d.expiresAt === "string"
  ) {
    return {
      testnet: true,
      networkLabel: d.networkLabel,
      assetSymbol: d.assetSymbol,
      amountDisplay: d.amountDisplay,
      recipientSummary: d.recipientSummary,
      expiresAt: d.expiresAt,
      requirementId: d.requirementId,
      accepts: Array.isArray(d.accepts)
        ? (d.accepts as PaymentChallengeDetails["accepts"])
        : undefined,
      resource: typeof d.resource === "string" ? d.resource : "/asp/v1/audit",
    };
  }
  return null;
}

export function mapPaidError(err: unknown): PaidFlowResult {
  if (err instanceof ApiClientError) {
    if (err.status === 402) {
      const challenge = challengeFromError(err);
      if (challenge) return { kind: "challenge", challenge };
    }
    if (err.code === "PAYMENT_SETTLEMENT_PENDING" || err.status === 202) {
      const details = err.details as { requirementId?: string } | null;
      const requirementId =
        details && typeof details.requirementId === "string" ? details.requirementId : undefined;
      return {
        kind: "settlement_pending",
        message: err.message || "Payment is still being confirmed. Do not pay again.",
        requirementId,
      };
    }
    if (err.code === "PAYMENT_EXPIRED") {
      return { kind: "error", state: "expired", message: err.message, code: err.code };
    }
    if (err.code === "FACILITATOR_UNAVAILABLE") {
      return {
        kind: "error",
        state: "facilitator_unavailable",
        message: err.message,
        code: err.code,
      };
    }
    if (err.code === "PAYMENT_VERIFICATION_FAILED" || err.code === "PAYMENT_SETTLEMENT_FAILED") {
      return {
        kind: "error",
        state: "failed_after_submission",
        message: err.message,
        code: err.code,
      };
    }
    if (err.code === "PAYMENT_MISMATCH" || err.code === "PAYMENT_REPLAY") {
      return { kind: "error", state: "rejected", message: err.message, code: err.code };
    }
    // Stale client Idempotency-Key reused with a different body — fix is client session reset,
    // not "Try payment again" with the same key. Server conflict rules are unchanged.
    if (err.code === "IDEMPOTENCY_CONFLICT") {
      return {
        kind: "error",
        state: "failed_before_submission",
        message:
          "Your audit details changed after the payment session started. Start a new payment session when ready.",
        code: err.code,
      };
    }
    return {
      kind: "error",
      state: "failed_after_submission",
      message: err.message || "Payment failed.",
      code: err.code,
    };
  }
  if (err instanceof Error && /user rejected|denied|reject/i.test(err.message)) {
    return { kind: "error", state: "rejected", message: "Wallet signature was rejected." };
  }
  if (
    err instanceof Error &&
    (/PAYMENT_AUTHORIZATION_SERIALIZE_FAILED|serialize a BigInt|Do not know how to serialize|Unknown encoding:\s*base64url/i.test(
      err.message,
    ) ||
      err.name === "PaymentAuthorizationSerializeError")
  ) {
    return {
      kind: "error",
      state: "failed_before_submission",
      message: "We couldn’t prepare the payment authorization. No payment was submitted.",
      code: "PAYMENT_AUTHORIZATION_SERIALIZE_FAILED",
    };
  }
  return {
    kind: "error",
    state: "failed_after_submission",
    message: err instanceof Error ? err.message : "Payment failed.",
  };
}

/**
 * Internal challenge request (402). Not a user-facing step —
 * called only after explicit Pay click when form/wallet/chain are ready.
 */
export async function requestPaymentChallenge(
  body: CreateAuditRequest,
  idempotencyKey: string,
): Promise<PaidFlowResult> {
  try {
    const response = await createPaidAudit(body, { idempotencyKey });
    return { kind: "accepted", response };
  } catch (err) {
    return mapPaidError(err);
  }
}

/**
 * Build official authorization + submit PAYMENT-SIGNATURE.
 * Never logs signature or raw payload.
 * Signer comes from wagmi WalletClient adapter (not custom EIP-1193 discovery).
 */
export async function signAndSubmitPaidAudit(params: {
  body: CreateAuditRequest;
  idempotencyKey: string;
  challenge: PaymentChallengeDetails;
  signer: BuyerSigner;
}): Promise<PaidFlowResult> {
  const accepts = params.challenge.accepts?.[0];
  if (!accepts) {
    return {
      kind: "error",
      state: "payment_failed",
      message: "Payment challenge is missing accept requirements.",
    };
  }

  let paymentSignatureHeader: string;
  try {
    const built = await buildOfficialPaymentAuthorization({
      accepts,
      resource: params.challenge.resource ?? "/asp/v1/audit",
      signer: params.signer,
    });
    paymentSignatureHeader = built.paymentSignatureHeader;
  } catch (err) {
    const mapped = mapPaidError(err);
    if (mapped.kind === "error" && mapped.state === "failed_after_submission") {
      return {
        kind: "error",
        state: "failed_before_submission",
        message: "We couldn’t prepare the payment authorization. No payment was submitted.",
        code: "PAYMENT_AUTHORIZATION_SERIALIZE_FAILED",
      };
    }
    return mapped;
  }

  try {
    const response = await createPaidAudit(params.body, {
      idempotencyKey: params.idempotencyKey,
      paymentSignatureHeader,
    });
    return { kind: "accepted", response };
  } catch (err) {
    return mapPaidError(err);
  }
}

export function isXLayerChain(chainId: number | undefined | null): boolean {
  return isXLayerTestnet(chainId);
}

/**
 * Primary paid CTA state for a single-action flow.
 * One primary action at a time — never "Request paid challenge" as user CTA.
 */
export type PaidPrimaryAction =
  | { kind: "connect"; label: string; enabled: boolean }
  | { kind: "switch"; label: string; enabled: boolean }
  | { kind: "pay"; label: string; enabled: boolean; disabledReason?: string }
  | { kind: "busy"; label: string }
  | { kind: "hidden" };

export function resolvePaidPrimaryAction(input: {
  formReady: boolean;
  isConnected: boolean;
  chainId: number | undefined | null;
  busy: boolean;
  pollActive: boolean;
  amountLabel: string;
  flowLocked: boolean;
  /**
   * After authorization submitted / verifying / settling / settled / audit handoff,
   * never show Pay (or Connect/Switch as a payment path).
   */
  hidePaymentCta?: boolean;
}): PaidPrimaryAction {
  if (input.hidePaymentCta) {
    return { kind: "hidden" };
  }
  if (input.busy || input.pollActive || input.flowLocked) {
    return { kind: "busy", label: "Working…" };
  }
  if (!input.isConnected) {
    return { kind: "connect", label: "Connect wallet", enabled: true };
  }
  if (!isXLayerTestnet(input.chainId)) {
    return { kind: "switch", label: "Switch to X Layer testnet", enabled: true };
  }
  if (!input.formReady) {
    return {
      kind: "pay",
      label: input.amountLabel,
      enabled: false,
      disabledReason: "Enter a valid public target URL and confirm consent to enable payment.",
    };
  }
  return { kind: "pay", label: input.amountLabel, enabled: true };
}
