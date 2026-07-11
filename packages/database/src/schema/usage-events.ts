import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { audits } from "./audits.js";

/**
 * Product usage events. audit_id is nullable for general events.
 * On audit hard-delete (rare/test): SET NULL to retain event history without FK failure.
 */
export const usageEvents = pgTable(
  "usage_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auditId: uuid("audit_id").references(() => audits.id, { onDelete: "set null" }),
    eventName: text("event_name").notNull(),
    properties: jsonb("properties").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("usage_events_event_name_idx").on(table.eventName),
    index("usage_events_audit_id_idx").on(table.auditId),
    index("usage_events_created_at_idx").on(table.createdAt),
  ],
);

export type UsageEventRow = typeof usageEvents.$inferSelect;
export type NewUsageEventRow = typeof usageEvents.$inferInsert;
