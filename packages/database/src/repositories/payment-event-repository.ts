import { eq } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  canTransitionPaymentStatus,
  type PaymentStatus,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { paymentEvents } from "../schema/payment-events.js";
import { mapDatabaseError } from "../utils/errors.js";
import { hashPaymentReference } from "../utils/hashing.js";

export type CreatePaymentEventInput = {
  auditId: string;
  provider: string;
  network: string;
  asset: string;
  /** Decimal string, e.g. "0.010000000000000000" */
  amount: string;
  recipient: string;
  /** Raw reference — hashed before storage. */
  paymentReference?: string;
  status?: PaymentStatus;
};

export type PaymentEventRecord = {
  id: string;
  auditId: string;
  provider: string;
  network: string;
  asset: string;
  amount: string;
  recipient: string;
  paymentReferenceHash: string | null;
  settlementTxHash: string | null;
  status: PaymentStatus;
  verifiedAt: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function mapPayment(row: typeof paymentEvents.$inferSelect): PaymentEventRecord {
  return {
    id: row.id,
    auditId: row.auditId,
    provider: row.provider,
    network: row.network,
    asset: row.asset,
    amount: String(row.amount),
    recipient: row.recipient,
    paymentReferenceHash: row.paymentReferenceHash,
    settlementTxHash: row.settlementTxHash,
    status: row.status,
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    settledAt: row.settledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PaymentEventRepository {
  constructor(
    private readonly db: Database,
    private readonly hashSecret: string,
  ) {}

  async create(input: CreatePaymentEventInput): Promise<PaymentEventRecord> {
    try {
      if (!/^\d+(\.\d+)?$/.test(input.amount)) {
        throw new DomainError(DomainErrorCode.INVALID_INPUT, "amount must be a decimal string");
      }
      const paymentReferenceHash = input.paymentReference
        ? hashPaymentReference(this.hashSecret, input.paymentReference)
        : null;

      try {
        const inserted = await this.db
          .insert(paymentEvents)
          .values({
            auditId: input.auditId,
            provider: input.provider,
            network: input.network,
            asset: input.asset,
            amount: input.amount,
            recipient: input.recipient,
            paymentReferenceHash,
            status: input.status ?? "pending",
          })
          .returning();
        const row = inserted[0];
        if (!row) {
          throw new DomainError(
            DomainErrorCode.DATABASE_UNAVAILABLE,
            "Failed to create payment event",
          );
        }
        return mapPayment(row);
      } catch (error) {
        const mapped = mapDatabaseError(error);
        if (mapped.code === DomainErrorCode.CONFLICT) {
          throw new DomainError(
            DomainErrorCode.DUPLICATE_PAYMENT_REFERENCE,
            "Payment reference already recorded",
          );
        }
        throw mapped;
      }
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findByPaymentReferenceHash(hash: string): Promise<PaymentEventRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(paymentEvents)
        .where(eq(paymentEvents.paymentReferenceHash, hash))
        .limit(1);
      return rows[0] ? mapPayment(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async updateStatus(
    id: string,
    to: PaymentStatus,
    options: { settlementTxHash?: string } = {},
  ): Promise<PaymentEventRecord> {
    try {
      const rows = await this.db
        .select()
        .from(paymentEvents)
        .where(eq(paymentEvents.id, id))
        .limit(1);
      const current = rows[0];
      if (!current) {
        throw new DomainError(DomainErrorCode.NOT_FOUND, "Payment event not found", { id });
      }
      if (!canTransitionPaymentStatus(current.status, to)) {
        throw new DomainError(
          DomainErrorCode.INVALID_STATE_TRANSITION,
          `Invalid payment status transition: ${current.status} → ${to}`,
        );
      }

      const now = new Date();
      const updated = await this.db
        .update(paymentEvents)
        .set({
          status: to,
          settlementTxHash: options.settlementTxHash ?? current.settlementTxHash,
          verifiedAt:
            to === "verified" || to === "settled"
              ? (current.verifiedAt ?? now)
              : current.verifiedAt,
          settledAt: to === "settled" ? now : current.settledAt,
          updatedAt: now,
        })
        .where(eq(paymentEvents.id, id))
        .returning();

      const row = updated[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.NOT_FOUND, "Payment event not found", { id });
      }
      return mapPayment(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }
}
