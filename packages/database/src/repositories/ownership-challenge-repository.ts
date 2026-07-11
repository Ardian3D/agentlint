import { and, eq, gt } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  type OwnershipChallengeMethod,
  type OwnershipChallengeStatus,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { ownershipChallenges } from "../schema/ownership-challenges.js";
import { mapDatabaseError } from "../utils/errors.js";
import { hashOwnershipToken } from "../utils/hashing.js";
import { generateOwnershipToken } from "../utils/public-slug.js";

export type CreateOwnershipChallengeInput = {
  targetId: string;
  method: OwnershipChallengeMethod;
  expiresAt: Date;
};

export type OwnershipChallengeRecord = {
  id: string;
  targetId: string;
  method: OwnershipChallengeMethod;
  tokenHash: string;
  status: OwnershipChallengeStatus;
  expiresAt: string;
  verifiedAt: string | null;
  createdAt: string;
};

function mapChallenge(row: typeof ownershipChallenges.$inferSelect): OwnershipChallengeRecord {
  return {
    id: row.id,
    targetId: row.targetId,
    method: row.method,
    tokenHash: row.tokenHash,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    verifiedAt: row.verifiedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class OwnershipChallengeRepository {
  constructor(
    private readonly db: Database,
    private readonly hashSecret: string,
  ) {}

  async create(input: CreateOwnershipChallengeInput): Promise<{
    challenge: OwnershipChallengeRecord;
    /** Raw token returned once. */
    token: string;
  }> {
    try {
      const token = generateOwnershipToken();
      const tokenHash = hashOwnershipToken(this.hashSecret, token);
      const inserted = await this.db
        .insert(ownershipChallenges)
        .values({
          targetId: input.targetId,
          method: input.method,
          tokenHash,
          status: "pending",
          expiresAt: input.expiresAt,
        })
        .returning();
      const row = inserted[0];
      if (!row) {
        throw new DomainError(
          DomainErrorCode.DATABASE_UNAVAILABLE,
          "Failed to create ownership challenge",
        );
      }
      return { challenge: mapChallenge(row), token };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findValidByTokenHash(
    tokenHash: string,
    now: Date = new Date(),
  ): Promise<OwnershipChallengeRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(ownershipChallenges)
        .where(
          and(
            eq(ownershipChallenges.tokenHash, tokenHash),
            eq(ownershipChallenges.status, "pending"),
            gt(ownershipChallenges.expiresAt, now),
          ),
        )
        .limit(1);
      return rows[0] ? mapChallenge(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async markVerified(id: string): Promise<OwnershipChallengeRecord> {
    try {
      const updated = await this.db
        .update(ownershipChallenges)
        .set({
          status: "verified",
          verifiedAt: new Date(),
        })
        .where(eq(ownershipChallenges.id, id))
        .returning();
      const row = updated[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.NOT_FOUND, "Ownership challenge not found", { id });
      }
      return mapChallenge(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async markExpired(id: string): Promise<OwnershipChallengeRecord> {
    try {
      const updated = await this.db
        .update(ownershipChallenges)
        .set({ status: "expired" })
        .where(eq(ownershipChallenges.id, id))
        .returning();
      const row = updated[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.NOT_FOUND, "Ownership challenge not found", { id });
      }
      return mapChallenge(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }
}
