import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { auditTargets } from "./audit-targets.js";
import { ownershipChallengeMethodEnum, ownershipChallengeStatusEnum } from "./enums.js";

/**
 * Ownership verification challenges (verification flow is a later phase).
 * Only token hashes are stored. Cascade with target for cleanup of orphan challenges.
 */
export const ownershipChallenges = pgTable(
  "ownership_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    targetId: uuid("target_id")
      .notNull()
      .references(() => auditTargets.id, { onDelete: "cascade" }),
    method: ownershipChallengeMethodEnum("method").notNull(),
    tokenHash: text("token_hash").notNull(),
    status: ownershipChallengeStatusEnum("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("ownership_challenges_target_id_idx").on(table.targetId),
    index("ownership_challenges_expires_at_idx").on(table.expiresAt),
    index("ownership_challenges_token_hash_idx").on(table.tokenHash),
  ],
);

export type OwnershipChallengeRow = typeof ownershipChallenges.$inferSelect;
export type NewOwnershipChallengeRow = typeof ownershipChallenges.$inferInsert;
