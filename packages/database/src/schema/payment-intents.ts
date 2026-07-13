import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { audits } from "./audits.js";

/**
 * Phase 7 payment intents / resource bindings.
 * Exists before audit creation; audit_id is set only after settlement unlocks prepare.
 * Amounts stored as integer base-unit strings (never float).
 * Raw signed payloads and facilitator secrets are never stored.
 */
export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requirementId: text("requirement_id").notNull(),
    requirementHash: text("requirement_hash").notNull(),
    operationType: text("operation_type").notNull(),
    resource: text("resource").notNull(),
    protocolVersion: integer("protocol_version").notNull().default(2),
    scheme: text("scheme").notNull().default("exact"),
    network: text("network").notNull(),
    chainId: integer("chain_id").notNull(),
    assetAddress: text("asset_address").notNull(),
    assetSymbol: text("asset_symbol").notNull(),
    assetDecimals: integer("asset_decimals").notNull(),
    /** Integer base units as decimal digits string (uint256-safe). */
    amountBaseUnits: text("amount_base_units").notNull(),
    recipient: text("recipient").notNull(),
    status: text("status").notNull().default("required"),
    authorizationFingerprint: text("authorization_fingerprint"),
    settlementTxHash: text("settlement_tx_hash"),
    idempotencyKeyHash: text("idempotency_key_hash"),
    requestFingerprint: text("request_fingerprint"),
    auditId: uuid("audit_id").references(() => audits.id, { onDelete: "restrict" }),
    publicHandle: text("public_handle"),
    safeErrorCode: text("safe_error_code"),
    priceVersion: text("price_version").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    /** Fencing token for multi-worker verify/settle ownership. Never a secret. */
    ownerToken: text("owner_token"),
    /** verification | settlement | reconcile | recovery */
    ownerPhase: text("owner_phase"),
    ownerExpiresAt: timestamp("owner_expires_at", { withTimezone: true }),
    reconcileAttempts: integer("reconcile_attempts").notNull().default(0),
    lastReconcileAt: timestamp("last_reconcile_at", { withTimezone: true }),
    /**
     * Compact JSON snapshot of paid request fields needed for recovery
     * (targetUrl, serviceName, serviceDescription only — never payment secrets).
     */
    requestSnapshot: text("request_snapshot"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_intents_requirement_id_uidx").on(table.requirementId),
    uniqueIndex("payment_intents_auth_fp_uidx")
      .on(table.authorizationFingerprint)
      .where(sql`${table.authorizationFingerprint} IS NOT NULL`),
    uniqueIndex("payment_intents_settlement_tx_uidx")
      .on(table.settlementTxHash)
      .where(sql`${table.settlementTxHash} IS NOT NULL`),
    uniqueIndex("payment_intents_idempotency_uidx")
      .on(table.idempotencyKeyHash)
      .where(sql`${table.idempotencyKeyHash} IS NOT NULL`),
    index("payment_intents_status_idx").on(table.status),
    index("payment_intents_idempotency_idx").on(table.idempotencyKeyHash),
    index("payment_intents_audit_id_idx").on(table.auditId),
    index("payment_intents_pending_reconcile_idx")
      .on(table.status, table.updatedAt)
      .where(sql`${table.status} = 'settlement_pending'`),
    index("payment_intents_settled_orphan_idx")
      .on(table.status, table.updatedAt)
      .where(sql`${table.status} = 'settled' AND ${table.publicHandle} IS NULL`),
  ],
);

export type PaymentIntentRow = typeof paymentIntents.$inferSelect;
export type NewPaymentIntentRow = typeof paymentIntents.$inferInsert;
