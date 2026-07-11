import { sql } from "drizzle-orm";
import { index, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { audits } from "./audits.js";
import { paymentStatusEnum } from "./enums.js";

/**
 * Payment ledger rows for Phase 7.
 * Cardinality: Audit 1 → N Payment Events (lifecycle history: pending → verified → settled, etc.).
 * RESTRICT delete from audits so financial history is not casually removed.
 * Amount is numeric/decimal (string at the driver boundary), never JS float math.
 * payment_reference_hash is unique when present (partial unique index).
 */
export const paymentEvents = pgTable(
  "payment_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auditId: uuid("audit_id")
      .notNull()
      .references(() => audits.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    network: text("network").notNull(),
    /** Free-form asset code (e.g. USDT, ETH) — not hard-coded to one asset. */
    asset: text("asset").notNull(),
    amount: numeric("amount", { precision: 36, scale: 18 }).notNull(),
    recipient: text("recipient").notNull(),
    paymentReferenceHash: text("payment_reference_hash"),
    settlementTxHash: text("settlement_tx_hash"),
    status: paymentStatusEnum("status").notNull().default("pending"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("payment_events_audit_id_idx").on(table.auditId),
    uniqueIndex("payment_events_payment_reference_hash_uidx")
      .on(table.paymentReferenceHash)
      .where(sql`${table.paymentReferenceHash} IS NOT NULL`),
    index("payment_events_settlement_tx_hash_idx").on(table.settlementTxHash),
    index("payment_events_status_idx").on(table.status),
  ],
);

export type PaymentEventRow = typeof paymentEvents.$inferSelect;
export type NewPaymentEventRow = typeof paymentEvents.$inferInsert;
