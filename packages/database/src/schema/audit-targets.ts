import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Normalized audit targets without credentials.
 * Public exposure must never be derived from hostname alone without path context.
 */
export const auditTargets = pgTable(
  "audit_targets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    normalizedUrl: text("normalized_url").notNull(),
    hostname: text("hostname").notNull(),
    targetHash: text("target_hash").notNull(),
    ownershipVerified: boolean("ownership_verified").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("audit_targets_target_hash_uidx").on(table.targetHash),
    index("audit_targets_hostname_idx").on(table.hostname),
  ],
);

export type AuditTargetRow = typeof auditTargets.$inferSelect;
export type NewAuditTargetRow = typeof auditTargets.$inferInsert;
