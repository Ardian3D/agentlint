import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * Operator-controlled target denylist (Phase 8).
 * Narrow deterministic rule types only — no user regex.
 */
export const targetDenylist = pgTable(
  "target_denylist",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ruleType: text("rule_type").notNull(),
    normalizedValue: text("normalized_value").notNull(),
    reasonCode: text("reason_code").notNull().default("OPERATOR_BLOCK"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdBy: text("created_by").notNull().default("operator"),
  },
  (table) => [
    uniqueIndex("target_denylist_rule_uidx").on(table.ruleType, table.normalizedValue),
    index("target_denylist_enabled_idx")
      .on(table.enabled)
      .where(sql`${table.enabled} = true`),
    check(
      "target_denylist_rule_type_chk",
      sql`${table.ruleType} IN ('exact_hostname', 'hostname_suffix', 'exact_origin')`,
    ),
  ],
);

export type TargetDenylistRow = typeof targetDenylist.$inferSelect;
export type NewTargetDenylistRow = typeof targetDenylist.$inferInsert;
