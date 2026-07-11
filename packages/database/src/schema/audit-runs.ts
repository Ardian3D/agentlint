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

/**
 * Sample request metadata for an audit.
 * sample_index is zero-based (0, 1, 2, ...).
 * Never store full response bodies.
 */
export const auditRuns = pgTable(
  "audit_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auditId: uuid("audit_id")
      .notNull()
      .references(() => audits.id, { onDelete: "cascade" }),
    sampleIndex: integer("sample_index").notNull(),
    statusCode: integer("status_code"),
    contentType: text("content_type"),
    responseBytes: integer("response_bytes"),
    dnsMs: integer("dns_ms"),
    ttfbMs: integer("ttfb_ms"),
    totalMs: integer("total_ms"),
    responseShape: jsonb("response_shape"),
    redirectChain: jsonb("redirect_chain"),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_runs_audit_id_idx").on(table.auditId),
    unique("audit_runs_audit_id_sample_index_uidx").on(table.auditId, table.sampleIndex),
    check("audit_runs_sample_index_nonneg", sql`${table.sampleIndex} >= 0`),
    check(
      "audit_runs_response_bytes_nonneg",
      sql`${table.responseBytes} IS NULL OR ${table.responseBytes} >= 0`,
    ),
    check("audit_runs_dns_ms_nonneg", sql`${table.dnsMs} IS NULL OR ${table.dnsMs} >= 0`),
    check("audit_runs_ttfb_ms_nonneg", sql`${table.ttfbMs} IS NULL OR ${table.ttfbMs} >= 0`),
    check("audit_runs_total_ms_nonneg", sql`${table.totalMs} IS NULL OR ${table.totalMs} >= 0`),
  ],
);

export type AuditRunRow = typeof auditRuns.$inferSelect;
export type NewAuditRunRow = typeof auditRuns.$inferInsert;
