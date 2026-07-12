import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { audits } from "./audits.js";
import { aiEnrichmentStatusEnum } from "./enums.js";

/**
 * MVP: at most one enrichment row per audit.
 * Never store raw prompts or full target response bodies.
 *
 * Claim lease (Phase 5 closure):
 * - `claimed_at` / `lease_expires_at` mark active pending work.
 * - Stale pending (lease expired) may be reclaimed by another worker.
 * - `attempt_count` increments on each successful claim.
 * - `updated_at` bumps on claim and terminal status writes.
 */
export const aiEnrichments = pgTable(
  "ai_enrichments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auditId: uuid("audit_id")
      .notNull()
      .references(() => audits.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    status: aiEnrichmentStatusEnum("status").notNull().default("pending"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    estimatedCostUsd: numeric("estimated_cost_usd", { precision: 12, scale: 8 }),
    validatedOutput: jsonb("validated_output"),
    errorCode: text("error_code"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    attemptCount: integer("attempt_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ai_enrichments_audit_id_uidx").on(table.auditId),
    index("ai_enrichments_status_idx").on(table.status),
    index("ai_enrichments_lease_expires_at_idx").on(table.leaseExpiresAt),
    check(
      "ai_enrichments_input_tokens_nonneg",
      sql`${table.inputTokens} IS NULL OR ${table.inputTokens} >= 0`,
    ),
    check(
      "ai_enrichments_output_tokens_nonneg",
      sql`${table.outputTokens} IS NULL OR ${table.outputTokens} >= 0`,
    ),
    check(
      "ai_enrichments_cost_nonneg",
      sql`${table.estimatedCostUsd} IS NULL OR ${table.estimatedCostUsd}::numeric >= 0`,
    ),
    check("ai_enrichments_attempt_count_nonneg", sql`${table.attemptCount} >= 0`),
  ],
);

export type AiEnrichmentRow = typeof aiEnrichments.$inferSelect;
export type NewAiEnrichmentRow = typeof aiEnrichments.$inferInsert;
