/**
 * Browser paid ASP flow helpers — no credentials, no raw signature logging.
 * Uses @agentlint/payments buyer builder (official ExactEvmScheme under the hood).
 */

import {
  buildOfficialPaymentAuthorization,
  createEip1193BuyerSigner,
  type PaymentRequirementAccept,
} from "@agentlint/payments/browser";
import {
  detectEip1193Provider,
  getChainId,
  isXLayerTestnet,
  requestAccounts,
  switchToXLayerTestnet,
  type Eip1193Provider,
} from "./wallet-adapter";
import {
  ApiClientError,
  createPaidAudit,
  type CreateAuditRequest,
  type CreateAuditResponse,
  type PaymentChallengeDetails,
} from "./api-client";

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
      accepts: Array.isArray(d.accepts) ? (d.accepts as PaymentRequirementAccept[]) : undefined,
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

/** Request unpaid challenge (402). */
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

export async function connectWalletOnClick(): Promise<{
  provider: Eip1193Provider;
  address: `0x${string}`;
  chainId: number;
}> {
  const provider = detectEip1193Provider();
  if (!provider) {
    throw new Error("WALLET_UNSUPPORTED");
  }
  const accounts = await requestAccounts(provider);
  const address = accounts[0];
  if (!address) throw new Error("WALLET_UNSUPPORTED");
  const chainId = await getChainId(provider);
  return { provider, address: address as `0x${string}`, chainId };
}

export async function ensureXLayerTestnet(provider: Eip1193Provider): Promise<number> {
  let chainId = await getChainId(provider);
  if (!isXLayerTestnet(chainId)) {
    await switchToXLayerTestnet(provider);
    chainId = await getChainId(provider);
  }
  if (!isXLayerTestnet(chainId)) {
    throw new Error("WRONG_CHAIN");
  }
  return chainId;
}

/**
 * Build official authorization + submit PAYMENT-SIGNATURE.
 * Never logs signature or raw payload.
 */
export async function signAndSubmitPaidAudit(params: {
  body: CreateAuditRequest;
  idempotencyKey: string;
  challenge: PaymentChallengeDetails;
  provider: Eip1193Provider;
  address: `0x${string}`;
}): Promise<PaidFlowResult> {
  const accepts = params.challenge.accepts?.[0];
  if (!accepts) {
    return {
      kind: "error",
      state: "payment_failed",
      message: "Payment challenge is missing accept requirements.",
    };
  }

  const signer = createEip1193BuyerSigner(params.provider, params.address);
  let paymentSignatureHeader: string;
  try {
    // Build + encode PAYMENT-SIGNATURE (browser-safe base64url). Never log result.
    const built = await buildOfficialPaymentAuthorization({
      accepts,
      resource: params.challenge.resource ?? "/asp/v1/audit",
      signer,
    });
    paymentSignatureHeader = built.paymentSignatureHeader;
  } catch (err) {
    // Pre-submission: encoding/sign failures must not look like post-submit failures.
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

export function isXLayerChain(chainId: number): boolean {
  return isXLayerTestnet(chainId);
}
