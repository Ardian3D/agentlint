import { boolean, check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * Singleton operational control plane (Phase 8).
 * Always id = 1. Updates use optimistic version (CAS).
 * Never store operator tokens or credentials here.
 */
export const operationalControls = pgTable(
  "operational_controls",
  {
    id: integer("id").primaryKey().default(1),
    acceptNewFreeAudits: boolean("accept_new_free_audits").notNull().default(true),
    acceptNewPaidAudits: boolean("accept_new_paid_audits").notNull().default(true),
    executeQueuedAudits: boolean("execute_queued_audits").notNull().default(true),
    aiEnrichmentEnabled: boolean("ai_enrichment_enabled").notNull().default(true),
    paymentIntakeEnabled: boolean("payment_intake_enabled").notNull().default(true),
    maintenanceMessage: text("maintenance_message"),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (table) => [
    check("operational_controls_singleton_chk", sql`${table.id} = 1`),
    check("operational_controls_version_positive_chk", sql`${table.version} >= 1`),
  ],
);

export type OperationalControlsRow = typeof operationalControls.$inferSelect;
export type NewOperationalControlsRow = typeof operationalControls.$inferInsert;
