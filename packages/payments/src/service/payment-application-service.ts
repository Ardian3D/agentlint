import { randomBytes } from "node:crypto";
import {
  PaymentEventRepository,
  PaymentIntentRepository,
  hashIdempotencyKey,
  type DatabaseClient,
  type PaymentIntentRecord,
} from "@agentlint/database";
import type { X402RuntimeConfig } from "../config/x402-config.js";
import {
  formatAmountForDisplay,
  summarizeRecipient,
  XLAYER_TESTNET_USDT0_EIP712_NAME,
  XLAYER_TESTNET_USDT0_EIP712_VERSION,
} from "../config/x402-config.js";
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
import { buildPublicPaymentProof, type PublicPaymentProof } from "./payment-proof.js";

export const ASP_AUDIT_RESOURCE = "/asp/v1/audit";

/** Lease for verify/settle ownership (ms). Stale claims are reclaimable. */
export const PAYMENT_OWNER_LEASE_MS = 60_000;

export type PaymentApplicationDeps = {
  db: DatabaseClient;
  hashSecret: string;
  config: X402RuntimeConfig;
  facilitator: FacilitatorAdapter;
  /** Optional logger — never log secrets/payloads. */
  log?: (msg: string, fields?: Record<string, unknown>) => void;
  /** Override lease for tests. */
  ownerLeaseMs?: number;
};

export type CreateRequirementInput = {
  body: unknown;
  idempotencyKey: string;
  requestId: string;
};

export type PaidUnlockResult = {
  intent: PaymentIntentRecord;
  paymentResponseHeader?: string;
  alreadySettled: boolean;
};

/** Safe public payment status DTO — no internal IDs, signatures, or raw facilitator data. */
export type PublicPaymentStatusView = {
  schemaVersion: "payment-status-v1";
  requirementStatus: string;
  paymentStatus: string;
  testnet: true;
  safeErrorCode: string | null;
  settlementPending: boolean;
  /**
   * True only when settled AND a publicHandle is attached on the intent.
   * Does not guarantee the audit row is readable yet (caller may enrich).
   */
  auditReady: boolean;
  publicHandle: string | null;
  /** Relative product path `/audits/<handle>` when auditReady; never absolute. */
  statusUrl: string | null;
  /**
   * Relative product path `/reports/<handle>` only when a report is known ready.
   * Base DTO leaves this null; ASP route may set it after confirming reportReady.
   */
  reportUrl: string | null;
  /**
   * Settled-only safe proof (explorer link). Absent/null when not settled or
   * when tx hash is not yet available (payment still confirmed).
   */
  paymentProof: PublicPaymentProof | null;
};

export type { PublicPaymentProof };

/** Opaque requirement id shape: req_ + base64url-ish. */
export function isValidRequirementId(requirementId: string): boolean {
  return (
    typeof requirementId === "string" &&
    requirementId.length >= 8 &&
    requirementId.length <= 128 &&
    /^req_[A-Za-z0-9_-]+$/.test(requirementId)
  );
}

function mapSafePaymentStatus(status: string): string {
  switch (status) {
    case "required":
      return "required";
    case "verification_pending":
    case "verified":
      return "verifying";
    case "settlement_pending":
      return "settlement_pending";
    case "settled":
      return "settled";
    case "failed":
      return "failed";
    case "expired":
      return "expired";
    case "manual_review":
      return "manual_review";
    default:
      return "unknown";
  }
}

function mapSafeRequirementStatus(status: string): string {
  return mapSafePaymentStatus(status);
}

function newRequirementId(): string {
  return `req_${randomBytes(16).toString("base64url")}`;
}

function newOwnerToken(): string {
  return `own_${randomBytes(16).toString("base64url")}`;
}

/** Safe subset of body for recovery — never payment headers/secrets. */
export function buildRequestSnapshot(body: unknown): string {
  const obj =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const safe = {
    targetUrl: typeof obj.targetUrl === "string" ? obj.targetUrl.slice(0, 2048) : "",
    serviceName: typeof obj.serviceName === "string" ? obj.serviceName.slice(0, 200) : undefined,
    serviceDescription:
      typeof obj.serviceDescription === "string"
        ? obj.serviceDescription.slice(0, 2000)
        : undefined,
  };
  return JSON.stringify(safe);
}

export function parseRequestSnapshot(snapshot: string | null): {
  targetUrl: string;
  serviceName?: string;
  serviceDescription?: string;
} | null {
  if (!snapshot) return null;
  try {
    const parsed = JSON.parse(snapshot) as {
      targetUrl?: string;
      serviceName?: string;
      serviceDescription?: string;
    };
    if (typeof parsed.targetUrl !== "string" || !parsed.targetUrl) return null;
    return {
      targetUrl: parsed.targetUrl,
      serviceName: parsed.serviceName,
      serviceDescription: parsed.serviceDescription,
    };
  } catch {
    return null;
  }
}

function requireIdempotencyKey(key: string | undefined): string {
  if (typeof key !== "string" || !key.trim()) {
    throw new PaymentError(
      "IDEMPOTENCY_KEY_REQUIRED",
      toPublicPaymentMessage("IDEMPOTENCY_KEY_REQUIRED"),
      400,
    );
  }
  return key.trim().slice(0, 256);
}

export class PaymentApplicationService {
  private readonly intents: PaymentIntentRepository;
  private readonly paymentEvents: PaymentEventRepository;
  private readonly ownerLeaseMs: number;

  constructor(private readonly deps: PaymentApplicationDeps) {
    this.intents = new PaymentIntentRepository(deps.db.db);
    this.paymentEvents = new PaymentEventRepository(deps.db.db, deps.hashSecret);
    this.ownerLeaseMs = deps.ownerLeaseMs ?? PAYMENT_OWNER_LEASE_MS;
  }

  isEnabled(): boolean {
    return this.deps.config.enabled;
  }

  getConfig(): X402RuntimeConfig {
    return this.deps.config;
  }

  getFacilitator(): FacilitatorAdapter {
    return this.deps.facilitator;
  }

  /**
   * Build server-authoritative 402 challenge for unpaid ASP audit create.
   * Idempotency-Key is required.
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

    const idemKey = requireIdempotencyKey(input.idempotencyKey);
    const requestFingerprint = fingerprintRequestBody(input.body);
    const idemHash = hashIdempotencyKey(this.deps.hashSecret, idemKey);
    const snapshot = buildRequestSnapshot(input.body);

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
      if (existing.status === "manual_review") {
        throw new PaymentError(
          "PAYMENT_MANUAL_REVIEW",
          toPublicPaymentMessage("PAYMENT_MANUAL_REVIEW"),
          409,
          { requirementId: existing.requirementId },
        );
      }
      if (existing.status === "settlement_pending") {
        throw new PaymentError(
          "PAYMENT_SETTLEMENT_PENDING",
          toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
          202,
          { requirementId: existing.requirementId },
        );
      }
      if (
        existing.status === "required" ||
        existing.status === "verification_pending" ||
        existing.status === "verified"
      ) {
        return this.to402Response(existing);
      }
      if (existing.status === "failed" || existing.status === "expired") {
        // Allow new challenge only via new idempotency key (unique constraint).
        throw new PaymentError(
          "PAYMENT_INVALID",
          "Previous payment attempt failed. Use a new Idempotency-Key for a new challenge.",
          409,
        );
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

    let intent: PaymentIntentRecord;
    try {
      intent = await this.intents.create({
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
        requestSnapshot: snapshot,
        priceVersion: cfg.priceVersion,
        expiresAt,
      });
    } catch {
      // Unique idempotency race — reload
      const raced = await this.intents.findByIdempotencyKeyHash(idemHash);
      if (raced) {
        if (raced.requestFingerprint !== requestFingerprint) {
          throw new PaymentError(
            "IDEMPOTENCY_CONFLICT",
            toPublicPaymentMessage("IDEMPOTENCY_CONFLICT"),
            409,
          );
        }
        return this.to402Response(raced);
      }
      throw new PaymentError("PAYMENT_INVALID", toPublicPaymentMessage("PAYMENT_INVALID"), 400);
    }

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
        // EIP-712 domain (official package map) — required by ExactEvmScheme buyer
        name: XLAYER_TESTNET_USDT0_EIP712_NAME,
        version: XLAYER_TESTNET_USDT0_EIP712_VERSION,
        assetTransferMethod: "eip3009",
        requirementId: intent.requirementId,
        testnet: true,
        assetSymbol: cfg.assetSymbol,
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
   * Verify + settle payment with fencing. Unlocks only when status becomes settled.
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

    const idemKey = requireIdempotencyKey(params.idempotencyKey);
    const requestFingerprint = fingerprintRequestBody(params.body);
    const idemHash = hashIdempotencyKey(this.deps.hashSecret, idemKey);
    const snapshot = buildRequestSnapshot(params.body);

    const header = getPaymentSignatureHeader(params.headers);
    if (!header) {
      try {
        const challenge = await this.createPaymentRequired({
          body: params.body,
          idempotencyKey: idemKey,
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
    if (!intent) {
      intent = await this.intents.findByIdempotencyKeyHash(idemHash);
    }

    if (!intent) {
      const created = await this.createPaymentRequired({
        body: params.body,
        idempotencyKey: idemKey,
        requestId: params.requestId,
      });
      intent = await this.intents.findByRequirementId(created.body.requirementId);
    }

    if (!intent) {
      throw new PaymentError("PAYMENT_INVALID", toPublicPaymentMessage("PAYMENT_INVALID"), 400);
    }

    // Always bind request fingerprint on paid retries
    if (intent.requestFingerprint && intent.requestFingerprint !== requestFingerprint) {
      throw new PaymentError(
        "IDEMPOTENCY_CONFLICT",
        toPublicPaymentMessage("IDEMPOTENCY_CONFLICT"),
        409,
      );
    }
    if (intent.idempotencyKeyHash && intent.idempotencyKeyHash !== idemHash) {
      // Same requirement with different idempotency key is not allowed for this operation.
      throw new PaymentError(
        "IDEMPOTENCY_CONFLICT",
        toPublicPaymentMessage("IDEMPOTENCY_CONFLICT"),
        409,
      );
    }

    if (unlocksPaidResource(intent.status as never)) {
      return { intent, alreadySettled: true };
    }

    if (intent.status === "manual_review") {
      throw new PaymentError(
        "PAYMENT_MANUAL_REVIEW",
        toPublicPaymentMessage("PAYMENT_MANUAL_REVIEW"),
        409,
        { requirementId: intent.requirementId },
      );
    }

    if (intent.status === "settlement_pending") {
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
        202,
        { requirementId: intent.requirementId },
      );
    }

    if (intent.status === "failed" || intent.status === "expired") {
      throw new PaymentError("PAYMENT_INVALID", toPublicPaymentMessage("PAYMENT_INVALID"), 400);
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

    // --- Claim verification ownership (fencing) ---
    const verifyToken = newOwnerToken();
    const claimed = await this.intents.claimOwnership({
      id: intent.id,
      phase: "verification",
      token: verifyToken,
      leaseMs: this.ownerLeaseMs,
      allowedStatuses: ["required", "verification_pending", "verified"],
    });

    if (!claimed) {
      // Another worker owns or already progressed — reload
      const reloaded = await this.intents.findById(intent.id);
      if (reloaded && unlocksPaidResource(reloaded.status as never)) {
        return { intent: reloaded, alreadySettled: true };
      }
      if (reloaded?.status === "settlement_pending") {
        throw new PaymentError(
          "PAYMENT_SETTLEMENT_PENDING",
          toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
          202,
          { requirementId: reloaded.requirementId },
        );
      }
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        "Payment is being processed. Do not pay again.",
        202,
        { requirementId: intent.requirementId },
      );
    }

    // Persist auth fingerprint + move to verification_pending under claim
    let current =
      (await this.intents.casUpdateStatus({
        id: claimed.id,
        fromStatus: claimed.status,
        toStatus: "verification_pending",
        authorizationFingerprint: authFp,
        requestSnapshot: snapshot,
        expectedOwnerToken: verifyToken,
        ownerToken: verifyToken,
        ownerPhase: "verification",
        ownerExpiresAt: new Date(Date.now() + this.ownerLeaseMs),
      })) ?? claimed;

    if (unlocksPaidResource(current.status as never)) {
      await this.intents.releaseOwnership({ id: current.id, token: verifyToken });
      return { intent: current, alreadySettled: true };
    }

    const requirements = this.toRequirements(current);

    // No DB transaction held across facilitator network I/O.
    let verifyResult;
    try {
      verifyResult = await this.deps.facilitator.verify(payload, requirements);
    } catch (error) {
      await this.intents.releaseOwnership({ id: current.id, token: verifyToken });
      throw error;
    }

    if (!verifyResult.isValid) {
      await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "verification_pending",
        toStatus: "failed",
        safeErrorCode: "PAYMENT_VERIFICATION_FAILED",
        expectedOwnerToken: verifyToken,
        clearOwner: true,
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
        expectedOwnerToken: verifyToken,
      })) ?? current;

    assertPaymentIntentTransition("verified", "settlement_pending");

    // Transition to settlement ownership under same token (or re-claim)
    const settleToken = verifyToken;
    current =
      (await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "verified",
        toStatus: "settlement_pending",
        expectedOwnerToken: settleToken,
        ownerToken: settleToken,
        ownerPhase: "settlement",
        ownerExpiresAt: new Date(Date.now() + this.ownerLeaseMs),
      })) ?? current;

    if (current.status !== "settlement_pending") {
      const reloaded = await this.intents.findById(current.id);
      if (reloaded && unlocksPaidResource(reloaded.status as never)) {
        return { intent: reloaded, alreadySettled: true };
      }
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
        202,
      );
    }

    let settleResult;
    try {
      settleResult = await this.deps.facilitator.settle(payload, requirements);
    } catch {
      // Leave settlement_pending for reconciliation; release owner so reconciler can claim
      await this.intents.releaseOwnership({ id: current.id, token: settleToken });
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
        202,
        { requirementId: current.requirementId },
      );
    }

    if (settleResult.pending && !settleResult.success) {
      await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "settlement_pending",
        toStatus: "settlement_pending",
        settlementTxHash: settleResult.txHash ?? null,
        safeErrorCode: "PAYMENT_SETTLEMENT_PENDING",
        expectedOwnerToken: settleToken,
        clearOwner: true,
      });
      throw new PaymentError(
        "PAYMENT_SETTLEMENT_PENDING",
        toPublicPaymentMessage("PAYMENT_SETTLEMENT_PENDING"),
        202,
        { requirementId: current.requirementId },
      );
    }

    if (!settleResult.success) {
      await this.intents.casUpdateStatus({
        id: current.id,
        fromStatus: "settlement_pending",
        toStatus: "failed",
        safeErrorCode: "PAYMENT_SETTLEMENT_FAILED",
        expectedOwnerToken: settleToken,
        clearOwner: true,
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
      // Terminal success clears transient settlement-pending error.
      safeErrorCode: null,
      expectedOwnerToken: settleToken,
      clearOwner: true,
    });

    if (!settled) {
      const reloaded = await this.intents.findById(current.id);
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
    });

    return {
      intent: settled,
      paymentResponseHeader,
      alreadySettled: false,
    };
  }

  /**
   * Link settled payment to created audit. Idempotent attach.
   * Sets audit_id + public_handle together when possible.
   * Same audit may re-attach; a different audit must not replace an existing attachment.
   */
  async attachAudit(params: {
    intentId: string;
    auditId?: string;
    publicHandle: string;
  }): Promise<PaymentIntentRecord | null> {
    const current = await this.intents.findById(params.intentId);
    if (!current) return null;
    if (current.status !== "settled") {
      return current;
    }

    // Reject conflicting attachment (different handle or different audit UUID).
    if (current.publicHandle && current.publicHandle !== params.publicHandle) {
      this.deps.log?.("payment_attach_conflict_handle", {
        requirementIdPrefix: current.requirementId.slice(0, 12),
      });
      return current;
    }
    if (current.auditId && params.auditId && current.auditId !== params.auditId) {
      this.deps.log?.("payment_attach_conflict_audit", {
        requirementIdPrefix: current.requirementId.slice(0, 12),
      });
      return current;
    }

    const nextAuditId = params.auditId ?? current.auditId;
    const nextHandle = params.publicHandle;
    const alreadyLinked =
      current.publicHandle === nextHandle &&
      (nextAuditId == null || current.auditId === nextAuditId) &&
      // Still repair if auditId was missing and we now have it.
      Boolean(current.auditId || !nextAuditId) &&
      current.safeErrorCode !== "PAYMENT_SETTLEMENT_PENDING";

    if (alreadyLinked && current.publicHandle === nextHandle && current.auditId) {
      return current;
    }

    // CAS attach: same settled→settled, fill missing fields, clear stale pending error.
    const updated = await this.intents.casUpdateStatus({
      id: params.intentId,
      fromStatus: "settled",
      toStatus: "settled",
      auditId: nextAuditId ?? undefined,
      publicHandle: nextHandle,
      safeErrorCode: null,
    });

    const row = updated ?? (await this.intents.findById(params.intentId));
    if (!row) return null;

    // If CAS lost a race but another worker attached the same handle, accept.
    if (row.publicHandle && row.publicHandle !== nextHandle) {
      return row;
    }

    if (nextAuditId) {
      try {
        await this.paymentEvents.create({
          auditId: nextAuditId,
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

  /**
   * Public, non-sensitive payment status for client restoration after settlement_pending.
   * Never exposes internal intent UUID, audit UUID, signatures, or raw facilitator data.
   */
  async getPublicPaymentStatus(requirementId: string): Promise<PublicPaymentStatusView | null> {
    if (!isValidRequirementId(requirementId)) {
      return null;
    }
    const intent = await this.intents.findByRequirementId(requirementId);
    if (!intent) return null;

    const settlementPending = intent.status === "settlement_pending";
    const settled = intent.status === "settled";
    // auditReady requires settled + attached opaque handle (never requirementId/UUID).
    const attachedHandle =
      settled && typeof intent.publicHandle === "string" && intent.publicHandle.length >= 16
        ? intent.publicHandle
        : null;
    const auditReady = Boolean(attachedHandle);

    // Stale transient error must not surface on terminal settled success.
    const safeErrorCode =
      settled && intent.safeErrorCode === "PAYMENT_SETTLEMENT_PENDING"
        ? null
        : intent.safeErrorCode;

    const publicHandle = attachedHandle;

    const paymentProof = settled
      ? buildPublicPaymentProof(intent, this.deps.config, {
          log: (code, fields) => this.deps.log?.(code, fields),
        })
      : null;

    return {
      schemaVersion: "payment-status-v1",
      requirementStatus: mapSafeRequirementStatus(intent.status),
      paymentStatus: mapSafePaymentStatus(intent.status),
      testnet: true,
      safeErrorCode,
      settlementPending,
      auditReady,
      publicHandle,
      // statusUrl only when handle is attached; reportUrl deferred until report readiness known.
      statusUrl: publicHandle ? `/audits/${publicHandle}` : null,
      reportUrl: null,
      paymentProof,
    };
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
        name: intent.assetSymbol,
        assetTransferMethod: "eip3009",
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
