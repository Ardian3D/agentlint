import { and, eq } from "drizzle-orm";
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
  auditId: string | null;
  publicHandle: string | null;
  safeErrorCode: string | null;
  priceVersion: string;
  expiresAt: string;
  verifiedAt: string | null;
  settledAt: string | null;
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
    auditId: row.auditId,
    publicHandle: row.publicHandle,
    safeErrorCode: row.safeErrorCode,
    priceVersion: row.priceVersion,
    expiresAt: row.expiresAt.toISOString(),
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    settledAt: row.settledAt?.toISOString() ?? null,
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
   * Compare-and-swap status transition. Returns null if ownership guard fails.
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
  }): Promise<PaymentIntentRecord | null> {
    try {
      const currentRows = await this.db
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.id, params.id))
        .limit(1);
      const current = currentRows[0];
      // Allow metadata attach on settled/replayed when from===to.
      if (!current) return null;
      if (current.status !== params.fromStatus) {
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
          verifiedAt:
            params.toStatus === "verified" ||
            params.toStatus === "settlement_pending" ||
            params.toStatus === "settled"
              ? (current.verifiedAt ?? now)
              : current.verifiedAt,
          settledAt: params.toStatus === "settled" ? now : current.settledAt,
          updatedAt: now,
        })
        .where(and(eq(paymentIntents.id, params.id), eq(paymentIntents.status, params.fromStatus)))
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
}
