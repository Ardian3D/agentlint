import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { audits } from "./audits.js";
import { confidenceEnum, findingCategoryEnum, findingSourceEnum, severityEnum } from "./enums.js";

export const findings = pgTable(
  "findings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auditId: uuid("audit_id")
      .notNull()
      .references(() => audits.id, { onDelete: "cascade" }),
    findingKey: text("finding_key").notNull(),
    checkId: text("check_id").notNull(),
    severity: severityEnum("severity").notNull(),
    category: findingCategoryEnum("category").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    evidence: jsonb("evidence").notNull(),
    remediation: text("remediation").notNull(),
    penalty: integer("penalty").notNull().default(0),
    confidence: confidenceEnum("confidence").notNull(),
    source: findingSourceEnum("source").notNull(),
    references: jsonb("references")
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("findings_audit_id_idx").on(table.auditId),
    index("findings_severity_idx").on(table.severity),
    unique("findings_audit_id_finding_key_uidx").on(table.auditId, table.findingKey),
    check("findings_penalty_nonneg", sql`${table.penalty} >= 0`),
  ],
);

export type FindingRow = typeof findings.$inferSelect;
export type NewFindingRow = typeof findings.$inferInsert;
