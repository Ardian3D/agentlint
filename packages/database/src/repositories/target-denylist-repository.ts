import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import type { Database } from "../client.js";
import { targetDenylist } from "../schema/target-denylist.js";
import { mapDatabaseError } from "../utils/errors.js";

export type DenylistRuleType = "exact_hostname" | "hostname_suffix" | "exact_origin";

export type TargetDenylistRecord = {
  id: string;
  ruleType: DenylistRuleType;
  normalizedValue: string;
  reasonCode: string;
  enabled: boolean;
  createdAt: string;
  expiresAt: string | null;
  createdBy: string;
};

export type CreateDenylistRuleInput = {
  ruleType: DenylistRuleType;
  normalizedValue: string;
  reasonCode?: string;
  expiresAt?: Date | null;
  createdBy: string;
};

function mapRow(row: typeof targetDenylist.$inferSelect): TargetDenylistRecord {
  return {
    id: row.id,
    ruleType: row.ruleType as DenylistRuleType,
    normalizedValue: row.normalizedValue,
    reasonCode: row.reasonCode,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdBy: row.createdBy,
  };
}

export class TargetDenylistRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateDenylistRuleInput): Promise<TargetDenylistRecord> {
    try {
      const inserted = await this.db
        .insert(targetDenylist)
        .values({
          ruleType: input.ruleType,
          normalizedValue: input.normalizedValue,
          reasonCode: (input.reasonCode ?? "OPERATOR_BLOCK").slice(0, 64),
          enabled: true,
          expiresAt: input.expiresAt ?? null,
          createdBy: input.createdBy.slice(0, 128),
        })
        .onConflictDoUpdate({
          target: [targetDenylist.ruleType, targetDenylist.normalizedValue],
          set: {
            enabled: true,
            reasonCode: (input.reasonCode ?? "OPERATOR_BLOCK").slice(0, 64),
            expiresAt: input.expiresAt ?? null,
            createdBy: input.createdBy.slice(0, 128),
          },
        })
        .returning();
      const row = inserted[0];
      if (!row) {
        throw new DomainError(
          DomainErrorCode.DATABASE_UNAVAILABLE,
          "Failed to create denylist rule",
        );
      }
      return mapRow(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findById(id: string): Promise<TargetDenylistRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(targetDenylist)
        .where(eq(targetDenylist.id, id))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /** Disable rule (soft) — preferred over hard delete for auditability. */
  async disable(id: string): Promise<TargetDenylistRecord | null> {
    try {
      const updated = await this.db
        .update(targetDenylist)
        .set({ enabled: false })
        .where(eq(targetDenylist.id, id))
        .returning();
      return updated[0] ? mapRow(updated[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async listEnabled(limit = 500): Promise<TargetDenylistRecord[]> {
    try {
      const now = new Date();
      const rows = await this.db
        .select()
        .from(targetDenylist)
        .where(
          and(
            eq(targetDenylist.enabled, true),
            or(isNull(targetDenylist.expiresAt), gt(targetDenylist.expiresAt, now)),
          ),
        )
        .limit(Math.min(Math.max(limit, 1), 2000));
      return rows.map(mapRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async listAll(limit = 200): Promise<TargetDenylistRecord[]> {
    try {
      const rows = await this.db
        .select()
        .from(targetDenylist)
        .orderBy(sql`${targetDenylist.createdAt} DESC`)
        .limit(Math.min(Math.max(limit, 1), 500));
      return rows.map(mapRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }
}
