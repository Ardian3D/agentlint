import { index, jsonb, pgTable, text, timestamp, uuid, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * Append-only operator audit log (Phase 8).
 * Application layer never updates or deletes rows in production.
 * Never store tokens, signatures, raw URLs with query, or API keys.
 */
export const operatorEvents = pgTable(
  "operator_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventType: text("event_type").notNull(),
    operatorLabel: text("operator_label").notNull(),
    requestId: text("request_id"),
    objectType: text("object_type"),
    objectIdHash: text("object_id_hash"),
    beforeState: jsonb("before_state").notNull().default({}),
    afterState: jsonb("after_state").notNull().default({}),
    result: text("result").notNull().default("ok"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("operator_events_event_type_idx").on(table.eventType),
    index("operator_events_created_at_idx").on(table.createdAt),
    index("operator_events_operator_label_idx").on(table.operatorLabel),
    check(
      "operator_events_result_chk",
      sql`${table.result} IN ('ok', 'rejected', 'error', 'dry_run')`,
    ),
  ],
);

export type OperatorEventRow = typeof operatorEvents.$inferSelect;
export type NewOperatorEventRow = typeof operatorEvents.$inferInsert;
