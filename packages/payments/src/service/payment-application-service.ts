import { randomBytes } from "node:crypto";
import {
  PaymentEventRepository,
  PaymentIntentRepository,
  hashIdempotencyKey,
  type DatabaseClient,
  type PaymentIntentRecord,
} from "@agentlint/database";
import type { X402RuntimeConfig } from "../config/x402-config.js";
import { formatAmountForDisplay, summarizeRecipient } from "../config/x402-config.js";
import { PaymentError, toPublicPaymentMessage } from "../contracts/errors.js";
import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
  getPaymentSignatureHeader,
  MAX_PAYMENT_SIGNATURE_HEADER_BYTES,
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  assertPaymentHeaderSize,
} from "../contracts/headers.js";
import { assertPaymentIntentTransition, unlocksPaidResource } from "../contracts/state-machine.js";
import type {
  PaymentPayloadV2,
  PaymentRequiredBody,
  PaymentRequirementAccept,
} from "../contracts/types.js";
import { X402_PROTOCOL_VERSION, X402_SCHEME_EXACT } from "../contracts/types.js";
import {
  fingerprintPaymentAuthorization,
  fingerprintRequestBody,
  fingerprintRequirement,
  sha256Hex,
} from "../replay/fingerprint.js";
import { assertPaymentBindings } from "../verification/binding.js";
import { FacilitatorAdapter } from "../x402/facilitator-adapter.js";

export const ASP_AUDIT_RESOURCE = "/asp/v1/audit";

export type PaymentApplicationDeps = {
  db: DatabaseClient;
  hashSecret: string;
  config: X402RuntimeConfig;
  facilitator: FacilitatorAdapter;
  /** Optional logger — never log secrets/payloads. */
  log?: (msg: string, fields?: Record<string, unknown>) => void;
};

export type CreateRequirementInput = {
  body: unknown;
  idempotencyKey?: string;
  requestId: string;
};

export type PaidUnlockResult = {
  intent: PaymentIntentRecord;
  paymentResponseHeader?: string;
  alreadySettled: boolean;
};

function newRequirementId(): string {
  return `req_${randomBytes(16).toString("base64url")}`;
}

function mapIntent(row: PaymentIntentRecord) {
  return row;
}

export class PaymentApplicationService {
  private readonly intents: PaymentIntentRepository;
  private readonly paymentEvents: PaymentEventRepository;

  constructor(private readonly deps: PaymentApplicationDeps) {
    this.intents = new PaymentIntentRepository(deps.db.db);
    this.paymentEvents = new PaymentEventRepository(deps.db.db, deps.hashSecret);
  }

  isEnabled(): boolean {
    return this.deps.config.enabled;
  }

  getConfig(): X402RuntimeConfig {
    return this.deps.config;
  }

  /**
   * Build server-authoritative 402 challenge for unpaid ASP audit create.
   */
  async createPaymentRequired(input: CreateRequirementInput): Promise<{
    statusCode: 402;
    body: PaymentRequiredBody;
    headers: Record<string, string>;
  }> {
    const cfg = this.deps.config;
    if (!cfg.enabled) {
      throw new PaymentError("PAYMENT_DISABLED", toPublicPaymentMessage("PAYMENT_DISABLED"), 503);
    }

    const requestFingerprint = fingerprintRequestBody(input.body);
    const idemHash = input.idempotencyKey
      ? hashIdempotencyKey(this.deps.hashSecret, input.idempotencyKey)
      : null;

    if (idemHash) {
      const existing = await this.intents.findByIdempotencyKeyHash(idemHash);
      if (existing) {
        if (existing.requestFingerprint && existing.requestFingerprint !== requestFingerprint) {
          throw new PaymentError(
            "IDEMPOTENCY_CONFLICT",
            toPublicPaymentMessage("IDEMPOTENCY_CONFLICT"),
            409,
          );
        }
        if (unlocksPaidResource(existing.status as never)) {
          // Settled — still return 402 body only if caller asked for challenge; prefer unlock path.
          throw new PaymentError(
            "PAYMENT_REPLAY",
            "Payment already settled for this idempotency key.",
            409,
            {
              intentId: existing.id,
              publicHandle: existing.publicHandle,
              settled: true,
            },
          );
        }
        if (
          existing.status === "required" ||
          existing.status === "settlement_pending" ||
          existing.status === "verification_pending" ||
          existing.status === "verified"
        ) {
          if (existing.status === "settlement_pending") {
            throw new PaymentError(
              "PAYMENT_SETTLEMENT_PENDING",
              toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
              202,
              { requirementId: existing.requirementId },
            );
          }
          return this.to402Response(existing);
        }
      }
    }

    const expiresAt = new Date(Date.now() + cfg.paymentTtlSeconds * 1000);
    const requirementId = newRequirementId();
    const requirementHash = fingerprintRequirement({
      protocolVersion: X402_PROTOCOL_VERSION,
      scheme: X402_SCHEME_EXACT,
      network: cfg.network,
      asset: cfg.assetAddress,
      amountBaseUnits: cfg.priceBaseUnits,
      payTo: cfg.payTo,
      resource: ASP_AUDIT_RESOURCE,
      expiresAt: expiresAt.toISOString(),
      priceVersion: cfg.priceVersion,
    });

    const intent = await this.intents.create({
      requirementId,
      requirementHash,
      operationType: "asp_audit_create",
      resource: ASP_AUDIT_RESOURCE,
      protocolVersion: X402_PROTOCOL_VERSION,
      scheme: X402_SCHEME_EXACT,
      network: cfg.network,
      chainId: cfg.chainId,
      assetAddress: cfg.assetAddress,
      assetSymbol: cfg.assetSymbol,
      assetDecimals: cfg.assetDecimals,
      amountBaseUnits: cfg.priceBaseUnits,
      recipient: cfg.payTo,
      status: "required",
      idempotencyKeyHash: idemHash,
      requestFingerprint,
      priceVersion: cfg.priceVersion,
      expiresAt,
    });

    this.deps.log?.("payment_requirement_created", {
      requirementIdPrefix: requirementId.slice(0, 12),
      network: cfg.network,
      requestId: input.requestId,
    });

    return this.to402Response(intent);
  }

  private to402Response(intent: PaymentIntentRecord): {
    statusCode: 402;
    body: PaymentRequiredBody;
    headers: Record<string, string>;
  } {
    const cfg = this.deps.config;
    const accepts: PaymentRequirementAccept = {
      scheme: X402_SCHEME_EXACT,
      network: intent.network,
      maxAmountRequired: intent.amountBaseUnits,
      asset: intent.assetAddress,
      payTo: intent.recipient,
      resource: intent.resource,
      description: "AgentLint paid readiness audit (X Layer testnet)",
      mimeType: "application/json",
      maxTimeoutSeconds: cfg.paymentTtlSeconds,
      extra: {
        name: cfg.assetSymbol,
        assetTransferMethod: "eip3009",
        requirementId: intent.requirementId,
        testnet: true,
      },
    };

    const body: PaymentRequiredBody = {
      x402Version: X402_PROTOCOL_VERSION,
      error: "PAYMENT_REQUIRED",
      message: toPublicPaymentMessage("PAYMENT_REQUIRED"),
      accepts: [accepts],
      resource: intent.resource,
      testnet: true,
      networkLabel: `X Layer testnet (${intent.network})`,
      assetSymbol: intent.assetSymbol,
      amountDisplay: formatAmountForDisplay(
        intent.amountBaseUnits,
        intent.assetDecimals,
        intent.assetSymbol,
      ),
      recipientSummary: summarizeRecipient(intent.recipient),
      expiresAt: intent.expiresAt,
      requirementId: intent.requirementId,
    };

    const encoded = encodePaymentRequiredHeader({
      x402Version: X402_PROTOCOL_VERSION,
      accepts: [accepts],
      resource: intent.resource,
      error: "PAYMENT_REQUIRED",
    });

    return {
      statusCode: 402,
      body,
      headers: {
        [PAYMENT_REQUIRED_HEADER]: encoded,
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    };
  }

  /**
   * Verify + settle payment. Unlocks only when status becomes settled.
   * Does not create audits — caller enqueues after this returns settled.
   */
  async verifyAndSettle(params: {
    headers: Record<string, string | string[] | undefined>;
    body: unknown;
    idempotencyKey?: string;
    requestId: string;
  }): Promise<PaidUnlockResult> {
    const cfg = this.deps.config;
    if (!cfg.enabled) {
      throw new PaymentError("PAYMENT_DISABLED", toPublicPaymentMessage("PAYMENT_DISABLED"), 503);
    }

    const header = getPaymentSignatureHeader(params.headers);
    if (!header) {
      // No payment — create requirement challenge (or surface settled/pending via errors).
      try {
        const challenge = await this.createPaymentRequired({
          body: params.body,
          idempotencyKey: params.idempotencyKey,
          requestId: params.requestId,
        });
        throw new PaymentError("PAYMENT_REQUIRED", challenge.body.message, 402, {
          challenge,
        });
      } catch (error) {
        if (
          error instanceof PaymentError &&
          error.code === "PAYMENT_REPLAY" &&
          error.details &&
          typeof error.details === "object" &&
          (error.details as { settled?: boolean }).settled
        ) {
          const intentId = (error.details as { intentId?: string }).intentId;
          if (intentId) {
            const intent = await this.intents.findById(intentId);
            if (intent && unlocksPaidResource(intent.status as never)) {
              return { intent, alreadySettled: true };
            }
          }
        }
        throw error;
      }
    }

    try {
      assertPaymentHeaderSize(header, MAX_PAYMENT_SIGNATURE_HEADER_BYTES);
    } catch {
      throw new PaymentError(
        "PAYMENT_HEADER_TOO_LARGE",
        toPublicPaymentMessage("PAYMENT_HEADER_TOO_LARGE"),
        400,
      );
    }

    let payload: PaymentPayloadV2;
    try {
      const decoded = decodePaymentSignatureHeader(header);
      payload = normalizePayload(decoded);
    } catch {
      throw new PaymentError("PAYMENT_MALFORMED", toPublicPaymentMessage("PAYMENT_MALFORMED"), 400);
    }

    const requirementId =
      (payload.accepted as { extra?: { requirementId?: string } } | undefined)?.extra
        ?.requirementId ??
      (typeof (payload.payload as { requirementId?: string } | undefined)?.requirementId ===
      "string"
        ? (payload.payload as { requirementId: string }).requirementId
        : undefined) ??
      extractRequirementIdFromExtra(payload);

    let intent: PaymentIntentRecord | null = null;
    if (requirementId) {
      intent = await this.intents.findByRequirementId(requirementId);
    }

    const idemHash = params.idempotencyKey
      ? hashIdempotencyKey(this.deps.hashSecret, params.idempotencyKey)
      : null;
    if (!intent && idemHash) {
      intent = await this.intents.findByIdempotencyKeyHash(idemHash);
    }

    if (!intent) {
      // Create intent from current server config and bind this payment once.
      const created = await this.createPaymentRequired({
        body: params.body,
        idempotencyKey: params.idempotencyKey,
        requestId: params.requestId,
      });
      intent = await this.intents.findByRequirementId(created.body.requirementId);
    }

    if (!intent) {
      throw new PaymentError("PAYMENT_INVALID", toPublicPaymentMessage("PAYMENT_INVALID"), 400);
    }

    if (unlocksPaidResource(intent.status as never)) {
      return { intent: mapIntent(intent), alreadySettled: true };
    }

    if (intent.status === "settlement_pending") {
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
        202,
        { requirementId: intent.requirementId },
      );
    }

    const requestFingerprint = fingerprintRequestBody(params.body);
    if (
      intent.requestFingerprint &&
      intent.requestFingerprint !== requestFingerprint &&
      intent.idempotencyKeyHash
    ) {
      throw new PaymentError(
        "IDEMPOTENCY_CONFLICT",
        toPublicPaymentMessage("IDEMPOTENCY_CONFLICT"),
        409,
      );
    }

    assertPaymentBindings({
      payload,
      config: cfg,
      resource: intent.resource,
      amountBaseUnits: intent.amountBaseUnits,
      expiresAt: new Date(intent.expiresAt),
    });

    const authFp = fingerprintPaymentAuthorization(payload);
    const existingAuth = await this.intents.findByAuthorizationFingerprint(authFp);
    if (existingAuth && existingAuth.id !== intent.id) {
      throw new PaymentError("PAYMENT_REPLAY", toPublicPaymentMessage("PAYMENT_REPLAY"), 409);
    }
    if (existingAuth && unlocksPaidResource(existingAuth.status as never)) {
      return { intent: existingAuth, alreadySettled: true };
    }

    // verification_pending
    let current =
      (await this.intents.casUpdateStatus({
        id: intent.id,
        fromStatus: intent.status,
        toStatus: "verification_pending",
        authorizationFingerprint: authFp,
      })) ?? intent;

    if (current.status === "settled" || current.status === "replayed") {
      return { intent: current, alreadySettled: true };
    }

    const requirements = this.toRequirements(current);

    // No DB transaction held across facilitator network I/O.
    const verifyResult = await this.deps.facilitator.verify(payload, requirements);
    if (!verifyResult.isValid) {
      await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "verification_pending",
        toStatus: "failed",
        safeErrorCode: "PAYMENT_VERIFICATION_FAILED",
      });
      throw new PaymentError(
        "PAYMENT_VERIFICATION_FAILED",
        toPublicPaymentMessage("PAYMENT_VERIFICATION_FAILED"),
        502,
      );
    }

    // verified is NOT unlock
    current =
      (await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "verification_pending",
        toStatus: "verified",
        authorizationFingerprint: authFp,
      })) ?? current;

    assertPaymentIntentTransition("verified", "settlement_pending");
    current =
      (await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "verified",
        toStatus: "settlement_pending",
      })) ?? current;

    const settleResult = await this.deps.facilitator.settle(payload, requirements);

    if (settleResult.pending && !settleResult.success) {
      await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "settlement_pending",
        toStatus: "settlement_pending",
        settlementTxHash: settleResult.txHash ?? null,
        safeErrorCode: "PAYMENT_SETTLEMENT_PENDING",
      });
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
        202,
      );
    }

    if (!settleResult.success) {
      await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "settlement_pending",
        toStatus: "failed",
        safeErrorCode: "PAYMENT_SETTLEMENT_FAILED",
      });
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_FAILED",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_FAILED"),
        502,
      );
    }

    const settled = await this.intents.casUpdateStatus({
      id: current.id,
      fromStatus: "settlement_pending",
      toStatus: "settled",
      authorizationFingerprint: authFp,
      settlementTxHash: settleResult.txHash ?? `mock:${sha256Hex(authFp).slice(0, 32)}`,
    });

    if (!settled) {
      // Concurrent settler won — reload
      const reloaded = await this.intents.findByRequirementId(current.requirementId);
      if (reloaded && unlocksPaidResource(reloaded.status as never)) {
        return { intent: reloaded, alreadySettled: true };
      }
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
        202,
      );
    }

    this.deps.log?.("payment_settled", {
      requirementIdPrefix: settled.requirementId.slice(0, 12),
      hasTx: Boolean(settled.settlementTxHash),
      requestId: params.requestId,
    });

    const paymentResponseHeader = encodePaymentResponseHeader({
      success: true,
      network: settled.network,
      // Do not include raw payload or secrets
    });

    return {
      intent: settled,
      paymentResponseHeader,
      alreadySettled: false,
    };
  }

  /**
   * Link settled payment to created audit. `auditId` is internal-only (never public).
   * When auditId is omitted, only publicHandle is stored on the intent.
   */
  async attachAudit(params: {
    intentId: string;
    auditId?: string;
    publicHandle: string;
  }): Promise<PaymentIntentRecord | null> {
    const current = await this.intents.findById(params.intentId);
    if (!current) return null;
    if (current.status !== "settled" && current.status !== "replayed") {
      return current;
    }

    const updated = await this.intents.casUpdateStatus({
      id: params.intentId,
      fromStatus: current.status,
      toStatus: current.status,
      auditId: params.auditId ?? current.auditId,
      publicHandle: params.publicHandle,
    });

    const row = updated ?? (await this.intents.findById(params.intentId));
    if (!row) return null;

    // Persist payment_events ledger only when we have a real audit UUID.
    if (params.auditId) {
      try {
        await this.paymentEvents.create({
          auditId: params.auditId,
          provider: "x402-okx",
          network: row.network,
          asset: row.assetSymbol,
          amount: baseUnitsToDecimalString(row.amountBaseUnits, row.assetDecimals),
          recipient: row.recipient,
          paymentReference: row.authorizationFingerprint ?? row.requirementId,
          status: "settled",
        });
      } catch {
        // Duplicate payment reference is safe (idempotent retry).
      }
    }

    return row;
  }

  private toRequirements(intent: PaymentIntentRecord): PaymentRequirementAccept {
    return {
      scheme: X402_SCHEME_EXACT,
      network: intent.network,
      maxAmountRequired: intent.amountBaseUnits,
      asset: intent.assetAddress,
      payTo: intent.recipient,
      resource: intent.resource,
      description: "AgentLint paid readiness audit (X Layer testnet)",
      mimeType: "application/json",
      maxTimeoutSeconds: this.deps.config.paymentTtlSeconds,
      extra: {
        requirementId: intent.requirementId,
        testnet: true,
      },
    };
  }
}

function normalizePayload(decoded: unknown): PaymentPayloadV2 {
  if (!decoded || typeof decoded !== "object") {
    throw new Error("malformed");
  }
  const obj = decoded as Record<string, unknown>;
  return {
    x402Version: Number(obj.x402Version ?? 2),
    scheme: String(obj.scheme ?? "exact"),
    network: String(obj.network ?? ""),
    payload:
      obj.payload && typeof obj.payload === "object"
        ? (obj.payload as Record<string, unknown>)
        : {},
    accepted:
      obj.accepted && typeof obj.accepted === "object"
        ? (obj.accepted as PaymentPayloadV2["accepted"])
        : undefined,
  };
}

function extractRequirementIdFromExtra(payload: PaymentPayloadV2): string | undefined {
  const extra = (payload.accepted as { extra?: { requirementId?: string } } | undefined)?.extra;
  return extra?.requirementId;
}

function baseUnitsToDecimalString(baseUnits: string, decimals: number): string {
  if (decimals === 0) return baseUnits;
  const padded = baseUnits.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals) || "0";
  const frac = padded.slice(-decimals);
  return `${whole}.${frac}`;
}

export { PAYMENT_REQUIRED_HEADER, PAYMENT_RESPONSE_HEADER };
