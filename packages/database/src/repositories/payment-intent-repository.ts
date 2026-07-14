import { and, eq, isNull, lt, lte, or, sql } from "drizzle-orm";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import type { Database } from "../client.js";
import { paymentIntents } from "../schema/payment-intents.js";
import { mapDatabaseError } from "../utils/errors.js";

export type CreatePaymentIntentInput = {
  requirementId: string;
  requirementHash: string;
  operationType: string;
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
  status?: string;
  idempotencyKeyHash?: string | null;
  requestFingerprint?: string | null;
  requestSnapshot?: string | null;
  priceVersion: string;
  expiresAt: Date;
};

export type PaymentIntentRecord = {
  id: string;
  requirementId: string;
  requirementHash: string;
  operationType: string;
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
  status: string;
  authorizationFingerprint: string | null;
  settlementTxHash: string | null;
  idempotencyKeyHash: string | null;
  requestFingerprint: string | null;
  requestSnapshot: string | null;
  auditId: string | null;
  publicHandle: string | null;
  safeErrorCode: string | null;
  priceVersion: string;
  expiresAt: string;
  verifiedAt: string | null;
  settledAt: string | null;
  ownerToken: string | null;
  ownerPhase: string | null;
  ownerExpiresAt: string | null;
  reconcileAttempts: number;
  lastReconcileAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function mapRow(row: typeof paymentIntents.$inferSelect): PaymentIntentRecord {
  return {
    id: row.id,
    requirementId: row.requirementId,
    requirementHash: row.requirementHash,
    operationType: row.operationType,
    resource: row.resource,
    protocolVersion: row.protocolVersion,
    scheme: row.scheme,
    network: row.network,
    chainId: row.chainId,
    assetAddress: row.assetAddress,
    assetSymbol: row.assetSymbol,
    assetDecimals: row.assetDecimals,
    amountBaseUnits: row.amountBaseUnits,
    recipient: row.recipient,
    status: row.status,
    authorizationFingerprint: row.authorizationFingerprint,
    settlementTxHash: row.settlementTxHash,
    idempotencyKeyHash: row.idempotencyKeyHash,
    requestFingerprint: row.requestFingerprint,
    requestSnapshot: row.requestSnapshot ?? null,
    auditId: row.auditId,
    publicHandle: row.publicHandle,
    safeErrorCode: row.safeErrorCode,
    priceVersion: row.priceVersion,
    expiresAt: row.expiresAt.toISOString(),
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    settledAt: row.settledAt?.toISOString() ?? null,
    ownerToken: row.ownerToken ?? null,
    ownerPhase: row.ownerPhase ?? null,
    ownerExpiresAt: row.ownerExpiresAt?.toISOString() ?? null,
    reconcileAttempts: row.reconcileAttempts ?? 0,
    lastReconcileAt: row.lastReconcileAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PaymentIntentRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreatePaymentIntentInput): Promise<PaymentIntentRecord> {
    try {
      if (!/^\d+$/.test(input.amountBaseUnits)) {
        throw new DomainError(
          DomainErrorCode.INVALID_INPUT,
          "amountBaseUnits must be an integer digit string",
        );
      }
      const inserted = await this.db
        .insert(paymentIntents)
        .values({
          requirementId: input.requirementId,
          requirementHash: input.requirementHash,
          operationType: input.operationType,
          resource: input.resource,
          protocolVersion: input.protocolVersion,
          scheme: input.scheme,
          network: input.network,
          chainId: input.chainId,
          assetAddress: input.assetAddress,
          assetSymbol: input.assetSymbol,
          assetDecimals: input.assetDecimals,
          amountBaseUnits: input.amountBaseUnits,
          recipient: input.recipient,
          status: input.status ?? "required",
          idempotencyKeyHash: input.idempotencyKeyHash ?? null,
          requestFingerprint: input.requestFingerprint ?? null,
          requestSnapshot: input.requestSnapshot ?? null,
          priceVersion: input.priceVersion,
          expiresAt: input.expiresAt,
        })
        .returning();
      const row = inserted[0];
      if (!row) {
        throw new DomainError(
          DomainErrorCode.DATABASE_UNAVAILABLE,
          "Failed to create payment intent",
        );
      }
      return mapRow(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findById(id: string): Promise<PaymentIntentRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.id, id))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findByRequirementId(requirementId: string): Promise<PaymentIntentRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.requirementId, requirementId))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * Lookup by opaque public handle (paid audit reports / restoration).
   * At most one settled intent should own a handle after attach.
   */
  async findByPublicHandle(publicHandle: string): Promise<PaymentIntentRecord | null> {
    if (!publicHandle || publicHandle.length < 16 || publicHandle.length > 128) {
      return null;
    }
    try {
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.publicHandle, publicHandle))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findByIdempotencyKeyHash(hash: string): Promise<PaymentIntentRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.idempotencyKeyHash, hash))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findByAuthorizationFingerprint(fp: string): Promise<PaymentIntentRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.authorizationFingerprint, fp))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * Compare-and-swap status transition with optional fencing token.
   * Returns null if ownership/status guard fails.
   */
  async casUpdateStatus(params: {
    id: string;
    fromStatus: string;
    toStatus: string;
    authorizationFingerprint?: string | null;
    settlementTxHash?: string | null;
    safeErrorCode?: string | null;
    auditId?: string | null;
    publicHandle?: string | null;
    requestSnapshot?: string | null;
    /** Require this owner token (fencing). */
    expectedOwnerToken?: string | null;
    ownerToken?: string | null;
    ownerPhase?: string | null;
    ownerExpiresAt?: Date | null;
    clearOwner?: boolean;
    incrementReconcileAttempts?: boolean;
    setLastReconcileAt?: boolean;
  }): Promise<PaymentIntentRecord | null> {
    try {
      const currentRows = await this.db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.id, params.id))
        .limit(1);
      const current = currentRows[0];
      if (!current) return null;
      if (current.status !== params.fromStatus) {
        return null;
      }
      if (
        params.expectedOwnerToken !== undefined &&
        params.expectedOwnerToken !== null &&
        current.ownerToken !== params.expectedOwnerToken
      ) {
        return null;
      }

      const now = new Date();
      const updated = await this.db
        .update(paymentIntents)
        .set({
          status: params.toStatus,
          authorizationFingerprint:
            params.authorizationFingerprint !== undefined
              ? params.authorizationFingerprint
              : current.authorizationFingerprint,
          settlementTxHash:
            params.settlementTxHash !== undefined
              ? params.settlementTxHash
              : current.settlementTxHash,
          safeErrorCode:
            params.safeErrorCode !== undefined ? params.safeErrorCode : current.safeErrorCode,
          auditId: params.auditId !== undefined ? params.auditId : current.auditId,
          publicHandle:
            params.publicHandle !== undefined ? params.publicHandle : current.publicHandle,
          requestSnapshot:
            params.requestSnapshot !== undefined ? params.requestSnapshot : current.requestSnapshot,
          ownerToken: params.clearOwner
            ? null
            : params.ownerToken !== undefined
              ? params.ownerToken
              : current.ownerToken,
          ownerPhase: params.clearOwner
            ? null
            : params.ownerPhase !== undefined
              ? params.ownerPhase
              : current.ownerPhase,
          ownerExpiresAt: params.clearOwner
            ? null
            : params.ownerExpiresAt !== undefined
              ? params.ownerExpiresAt
              : current.ownerExpiresAt,
          reconcileAttempts: params.incrementReconcileAttempts
            ? (current.reconcileAttempts ?? 0) + 1
            : current.reconcileAttempts,
          lastReconcileAt: params.setLastReconcileAt ? now : current.lastReconcileAt,
          verifiedAt:
            params.toStatus === "verified" ||
            params.toStatus === "settlement_pending" ||
            params.toStatus === "settled"
              ? (current.verifiedAt ?? now)
              : current.verifiedAt,
          settledAt: params.toStatus === "settled" ? (current.settledAt ?? now) : current.settledAt,
          updatedAt: now,
        })
        .where(
          and(
            eq(paymentIntents.id, params.id),
            eq(paymentIntents.status, params.fromStatus),
            params.expectedOwnerToken
              ? eq(paymentIntents.ownerToken, params.expectedOwnerToken)
              : sql`true`,
          ),
        )
        .returning();
      return updated[0] ? mapRow(updated[0]) : null;
    } catch (error) {
      const mapped = mapDatabaseError(error);
      if (mapped.code === DomainErrorCode.CONFLICT) {
        return null;
      }
      throw mapped;
    }
  }

  /**
   * Claim ownership for a phase (verification / settlement / reconcile / recovery).
   * Multi-worker safe: only one claim wins. Stale claims (expired) are reclaimable.
   */
  async claimOwnership(params: {
    id: string;
    phase: string;
    token: string;
    leaseMs: number;
    allowedStatuses: string[];
  }): Promise<PaymentIntentRecord | null> {
    try {
      const now = new Date();
      const expires = new Date(now.getTime() + params.leaseMs);
      const statusList = params.allowedStatuses;
      if (statusList.length === 0) return null;

      // Build status filter
      const statusConditions =
        statusList.length === 1
          ? eq(paymentIntents.status, statusList[0]!)
          : or(...statusList.map((s) => eq(paymentIntents.status, s)));

      const updated = await this.db
        .update(paymentIntents)
        .set({
          ownerToken: params.token,
          ownerPhase: params.phase,
          ownerExpiresAt: expires,
          updatedAt: now,
        })
        .where(
          and(
            eq(paymentIntents.id, params.id),
            statusConditions!,
            or(
              isNull(paymentIntents.ownerToken),
              isNull(paymentIntents.ownerExpiresAt),
              lte(paymentIntents.ownerExpiresAt, now),
            ),
          ),
        )
        .returning();
      return updated[0] ? mapRow(updated[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async releaseOwnership(params: {
    id: string;
    token: string;
  }): Promise<PaymentIntentRecord | null> {
    try {
      const now = new Date();
      const updated = await this.db
        .update(paymentIntents)
        .set({
          ownerToken: null,
          ownerPhase: null,
          ownerExpiresAt: null,
          updatedAt: now,
        })
        .where(and(eq(paymentIntents.id, params.id), eq(paymentIntents.ownerToken, params.token)))
        .returning();
      return updated[0] ? mapRow(updated[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /** List settlement_pending intents eligible for reconciliation (bounded). */
  async listSettlementPendingForReconcile(params: {
    limit: number;
    minAgeMs: number;
    maxAttempts: number;
  }): Promise<PaymentIntentRecord[]> {
    try {
      const cutoff = new Date(Date.now() - params.minAgeMs);
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.status, "settlement_pending"),
            lte(paymentIntents.updatedAt, cutoff),
            lt(paymentIntents.reconcileAttempts, params.maxAttempts),
            or(
              isNull(paymentIntents.ownerToken),
              isNull(paymentIntents.ownerExpiresAt),
              lte(paymentIntents.ownerExpiresAt, new Date()),
            ),
          ),
        )
        .limit(Math.min(Math.max(params.limit, 1), 100));
      return rows.map(mapRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * Settled intents missing audit linkage:
   * - no public_handle (crash before attach), or
   * - public_handle set but audit_id still null (partial attach / historical bug).
   * Grace period avoids racing the normal request path.
   */
  async listSettledWithoutAudit(params: {
    limit: number;
    graceMs: number;
  }): Promise<PaymentIntentRecord[]> {
    try {
      const cutoff = new Date(Date.now() - params.graceMs);
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.status, "settled"),
            or(isNull(paymentIntents.publicHandle), isNull(paymentIntents.auditId)),
            lte(paymentIntents.updatedAt, cutoff),
            or(
              isNull(paymentIntents.ownerToken),
              isNull(paymentIntents.ownerExpiresAt),
              lte(paymentIntents.ownerExpiresAt, new Date()),
            ),
          ),
        )
        .limit(Math.min(Math.max(params.limit, 1), 100));
      return rows.map(mapRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * Bounded repair scan: settled rows with stale transient pending error and/or
   * missing audit_id while public_handle is present. Does not alter non-settled rows.
   */
  async listSettledNeedingRepair(params: { limit: number }): Promise<PaymentIntentRecord[]> {
    try {
      const rows = await this.db
        .select()
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.status, "settled"),
            or(
              eq(paymentIntents.safeErrorCode, "PAYMENT_SETTLEMENT_PENDING"),
              and(
                // public_handle present, audit_id null
                sql`${paymentIntents.publicHandle} is not null`,
                isNull(paymentIntents.auditId),
              ),
            ),
          ),
        )
        .limit(Math.min(Math.max(params.limit, 1), 500));
      return rows.map(mapRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }
}
