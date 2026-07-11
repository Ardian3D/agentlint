import { eq } from "drizzle-orm";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import type { Database } from "../client.js";
import { auditTargets } from "../schema/audit-targets.js";
import { assertNoCredentialsInUrl } from "../utils/redaction-guard.js";
import { hashTarget } from "../utils/hashing.js";
import { mapDatabaseError } from "../utils/errors.js";

export type CreateAuditTargetInput = {
  normalizedUrl: string;
  hostname: string;
  /** Optional precomputed hash; otherwise derived from normalizedUrl. */
  targetHash?: string;
  ownershipVerified?: boolean;
};

export type AuditTargetRecord = {
  id: string;
  normalizedUrl: string;
  hostname: string;
  targetHash: string;
  ownershipVerified: boolean;
  createdAt: string;
  updatedAt: string;
};

function mapTarget(row: typeof auditTargets.$inferSelect): AuditTargetRecord {
  return {
    id: row.id,
    normalizedUrl: row.normalizedUrl,
    hostname: row.hostname,
    targetHash: row.targetHash,
    ownershipVerified: row.ownershipVerified,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class AuditTargetRepository {
  constructor(private readonly db: Database) {}

  async findById(id: string): Promise<AuditTargetRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(auditTargets)
        .where(eq(auditTargets.id, id))
        .limit(1);
      return rows[0] ? mapTarget(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findByTargetHash(targetHash: string): Promise<AuditTargetRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(auditTargets)
        .where(eq(auditTargets.targetHash, targetHash))
        .limit(1);
      return rows[0] ? mapTarget(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * Create a target or return the existing one with the same target_hash.
   * Race-safe via unique constraint on target_hash.
   */
  async createOrGet(input: CreateAuditTargetInput): Promise<{
    target: AuditTargetRecord;
    created: boolean;
  }> {
    try {
      assertNoCredentialsInUrl(input.normalizedUrl);
      const hostname = input.hostname.toLowerCase();
      const targetHash = input.targetHash ?? hashTarget(input.normalizedUrl);

      const existing = await this.findByTargetHash(targetHash);
      if (existing) {
        return { target: existing, created: false };
      }

      try {
        const inserted = await this.db
          .insert(auditTargets)
          .values({
            normalizedUrl: input.normalizedUrl,
            hostname,
            targetHash,
            ownershipVerified: input.ownershipVerified ?? false,
          })
          .returning();
        const row = inserted[0];
        if (!row) {
          throw new DomainError(
            DomainErrorCode.DATABASE_UNAVAILABLE,
            "Failed to create audit target",
          );
        }
        return { target: mapTarget(row), created: true };
      } catch (error) {
        // Concurrent insert: re-fetch winner
        const raced = await this.findByTargetHash(targetHash);
        if (raced) {
          return { target: raced, created: false };
        }
        throw mapDatabaseError(error);
      }
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }
}
