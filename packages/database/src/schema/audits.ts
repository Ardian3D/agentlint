import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { auditTargets } from "./audit-targets.js";
import { auditModeEnum, auditSourceEnum, auditStatusEnum, gradeEnum } from "./enums.js";

/**
 * One audit attempt. Re-audits create new rows; history is never overwritten.
 * sample_index convention for child runs: zero-based (0, 1, 2, ...).
 */
export const audits = pgTable(
  "audits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    targetId: uuid("target_id")
      .notNull()
      .references(() => auditTargets.id, { onDelete: "restrict" }),
    source: auditSourceEnum("source").notNull(),
    status: auditStatusEnum("status").notNull().default("pending"),
    auditMode: auditModeEnum("audit_mode").notNull().default("passive_public"),
    /**
     * Opaque public share/status handle (128-bit base64url).
     * Never sequential; not derivable from audit UUID.
     * Used for unlisted status polling and report access.
     */
    publicHandle: text("public_handle").notNull(),
    scoreVersion: text("score_version"),
    engineVersion: text("engine_version"),
    overallScore: integer("overall_score"),
    grade: gradeEnum("grade"),
    requestFingerprint: text("request_fingerprint").notNull(),
    /** HMAC hash of raw idempotency key — never store the raw key. */
    idempotencyKeyHash: text("idempotency_key_hash"),
    inputSnapshot: jsonb("input_snapshot").notNull(),
    scoreBreakdown: jsonb("score_breakdown"),
    limitations: jsonb("limitations")
      .notNull()
      .default(sql`'[]'::jsonb`),
    errorCode: text("error_code"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audits_target_id_idx").on(table.targetId),
    index("audits_status_idx").on(table.status),
    index("audits_created_at_idx").on(table.createdAt),
    index("audits_request_fingerprint_idx").on(table.requestFingerprint),
    index("audits_idempotency_key_hash_idx").on(table.idempotencyKeyHash),
    uniqueIndex("audits_public_handle_uidx").on(table.publicHandle),
    uniqueIndex("audits_idempotency_key_hash_uidx")
      .on(table.idempotencyKeyHash)
      .where(sql`${table.idempotencyKeyHash} IS NOT NULL`),
    check(
      "audits_overall_score_range",
      sql`${table.overallScore} IS NULL OR (${table.overallScore} >= 0 AND ${table.overallScore} <= 100)`,
    ),
    check(
      "audits_completed_after_started",
      sql`${table.completedAt} IS NULL OR ${table.startedAt} IS NULL OR ${table.completedAt} >= ${table.startedAt}`,
    ),
  ],
);

export type AuditRow = typeof audits.$inferSelect;
export type NewAuditRow = typeof audits.$inferInsert;
