import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { audits } from "./audits.js";
import { reportVisibilityEnum } from "./enums.js";

/**
 * One report per audit. report_json is an immutable snapshot after finalize.
 * Visibility may change via a dedicated method; snapshot content may not.
 */
export const reports = pgTable(
  "reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auditId: uuid("audit_id")
      .notNull()
      .references(() => audits.id, { onDelete: "cascade" }),
    publicSlug: text("public_slug").notNull(),
    visibility: reportVisibilityEnum("visibility").notNull().default("unlisted"),
    /** HMAC hash of raw badge management token — never store the raw token. */
    badgeTokenHash: text("badge_token_hash"),
    reportJson: jsonb("report_json").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("reports_audit_id_uidx").on(table.auditId),
    uniqueIndex("reports_public_slug_uidx").on(table.publicSlug),
    index("reports_visibility_idx").on(table.visibility),
  ],
);

export type ReportRow = typeof reports.$inferSelect;
export type NewReportRow = typeof reports.$inferInsert;
