import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  type AuditDomain,
  type AuditInputSnapshotInput,
  type AuditMode,
  type AuditSource,
  type AuditStatus,
  type Grade,
  type ScoreBreakdown,
  canTransitionAuditStatus,
  auditInputSnapshotSchema,
  scoreBreakdownSchema,
  auditLimitationsSchema,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { audits } from "../schema/audits.js";
import { mapAuditRow } from "../mappers.js";
import { mapDatabaseError } from "../utils/errors.js";
import { hashIdempotencyKey } from "../utils/hashing.js";
import { generatePublicHandle } from "../utils/public-slug.js";

export type CreateAuditInput = {
  targetId: string;
  source: AuditSource;
  auditMode: AuditMode;
  requestFingerprint: string;
  inputSnapshot: AuditInputSnapshotInput;
  /** Raw key — will be hashed; never stored. */
  idempotencyKey?: string;
  /** Optional pre-generated public handle (tests); otherwise generated securely. */
  publicHandle?: string;
  scoreVersion?: string | null;
  engineVersion?: string | null;
  status?: Extract<AuditStatus, "pending" | "rejected">;
  errorCode?: string | null;
  limitations?: string[];
};

export type CompleteAuditInput = {
  overallScore: number;
  grade: Grade;
  scoreVersion: string;
  engineVersion: string;
  scoreBreakdown: ScoreBreakdown;
  limitations?: string[];
};

export class AuditRepository {
  constructor(
    private readonly db: Database,
    private readonly hashSecret: string,
  ) {}

  async findById(id: string): Promise<AuditDomain | null> {
    try {
      const rows = await this.db.select().from(audits).where(eq(audits.id, id)).limit(1);
      return rows[0] ? mapAuditRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findByPublicHandle(publicHandle: string): Promise<AuditDomain | null> {
    try {
      const rows = await this.db
        .select()
        .from(audits)
        .where(eq(audits.publicHandle, publicHandle))
        .limit(1);
      return rows[0] ? mapAuditRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findByIdempotencyKeyHash(idempotencyKeyHash: string): Promise<AuditDomain | null> {
    try {
      const rows = await this.db
        .select()
        .from(audits)
        .where(eq(audits.idempotencyKeyHash, idempotencyKeyHash))
        .limit(1);
      return rows[0] ? mapAuditRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findLatestCompletedByTargetId(targetId: string): Promise<AuditDomain | null> {
    try {
      const rows = await this.db
        .select()
        .from(audits)
        .where(and(eq(audits.targetId, targetId), eq(audits.status, "completed")))
        .orderBy(desc(audits.completedAt), desc(audits.createdAt))
        .limit(1);
      return rows[0] ? mapAuditRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async create(input: CreateAuditInput): Promise<AuditDomain> {
    try {
      const inputSnapshot = auditInputSnapshotSchema.parse(input.inputSnapshot);
      const limitations = auditLimitationsSchema.parse(input.limitations ?? []);
      const idempotencyKeyHash = input.idempotencyKey
        ? hashIdempotencyKey(this.hashSecret, input.idempotencyKey)
        : null;
      const publicHandle = input.publicHandle ?? generatePublicHandle();

      const inserted = await this.db
        .insert(audits)
        .values({
          targetId: input.targetId,
          source: input.source,
          auditMode: input.auditMode,
          status: input.status ?? "pending",
          publicHandle,
          requestFingerprint: input.requestFingerprint,
          idempotencyKeyHash,
          inputSnapshot,
          limitations,
          scoreVersion: input.scoreVersion ?? null,
          engineVersion: input.engineVersion ?? null,
          errorCode: input.errorCode ?? null,
        })
        .returning();

      const row = inserted[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.DATABASE_UNAVAILABLE, "Failed to create audit");
      }
      return mapAuditRow(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  /**
   * Idempotent create: same key + same fingerprint → existing audit;
   * same key + different fingerprint → IDEMPOTENCY_CONFLICT.
   * Race handled by unique partial index on idempotency_key_hash.
   */
  async createIdempotently(input: CreateAuditInput & { idempotencyKey: string }): Promise<{
    audit: AuditDomain;
    created: boolean;
  }> {
    try {
      const keyHash = hashIdempotencyKey(this.hashSecret, input.idempotencyKey);
      const existing = await this.findByIdempotencyKeyHash(keyHash);
      if (existing) {
        if (existing.requestFingerprint !== input.requestFingerprint) {
          throw new DomainError(
            DomainErrorCode.IDEMPOTENCY_CONFLICT,
            "Idempotency key already used with a different request fingerprint",
            {
              existingAuditId: existing.id,
            },
          );
        }
        return { audit: existing, created: false };
      }

      try {
        const audit = await this.create(input);
        return { audit, created: true };
      } catch (error) {
        const mapped = error instanceof DomainError ? error : mapDatabaseError(error);
        if (mapped.code === DomainErrorCode.CONFLICT) {
          const raced = await this.findByIdempotencyKeyHash(keyHash);
          if (raced) {
            if (raced.requestFingerprint !== input.requestFingerprint) {
              throw new DomainError(
                DomainErrorCode.IDEMPOTENCY_CONFLICT,
                "Idempotency key already used with a different request fingerprint",
                { existingAuditId: raced.id },
              );
            }
            return { audit: raced, created: false };
          }
        }
        throw mapped;
      }
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async markRunning(auditId: string): Promise<AuditDomain> {
    return this.transition(auditId, "running", {
      startedAt: new Date(),
    });
  }

  /**
   * Atomic claim: only one concurrent caller wins pending → running.
   * Returns null when the row is missing, not pending, or lost the race.
   */
  async tryMarkRunning(auditId: string): Promise<AuditDomain | null> {
    try {
      const updated = await this.db
        .update(audits)
        .set({
          status: "running",
          startedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(audits.id, auditId), eq(audits.status, "pending")))
        .returning();
      const row = updated[0];
      return row ? mapAuditRow(row) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async markCompleted(auditId: string, input: CompleteAuditInput): Promise<AuditDomain> {
    const scoreBreakdown = scoreBreakdownSchema.parse(input.scoreBreakdown);
    const limitations = auditLimitationsSchema.parse(input.limitations ?? []);
    if (input.overallScore < 0 || input.overallScore > 100) {
      throw new DomainError(DomainErrorCode.INVALID_INPUT, "overallScore must be 0–100");
    }
    return this.transition(auditId, "completed", {
      overallScore: input.overallScore,
      grade: input.grade,
      scoreVersion: input.scoreVersion,
      engineVersion: input.engineVersion,
      scoreBreakdown,
      limitations,
      completedAt: new Date(),
      errorCode: null,
    });
  }

  async markFailed(
    auditId: string,
    options: { status?: "failed" | "timed_out" | "rejected"; errorCode?: string } = {},
  ): Promise<AuditDomain> {
    const to = options.status ?? "failed";
    return this.transition(auditId, to, {
      errorCode: options.errorCode ?? null,
      completedAt: new Date(),
    });
  }

  private async transition(
    auditId: string,
    to: AuditStatus,
    patch: Partial<typeof audits.$inferInsert>,
  ): Promise<AuditDomain> {
    try {
      const current = await this.findById(auditId);
      if (!current) {
        throw new DomainError(DomainErrorCode.AUDIT_NOT_FOUND, "Audit not found", { auditId });
      }
      if (!canTransitionAuditStatus(current.status, to)) {
        throw new DomainError(
          DomainErrorCode.INVALID_STATE_TRANSITION,
          `Invalid audit status transition: ${current.status} → ${to}`,
          { from: current.status, to },
        );
      }

      const updated = await this.db
        .update(audits)
        .set({
          ...patch,
          status: to,
          updatedAt: new Date(),
        })
        .where(eq(audits.id, auditId))
        .returning();

      const row = updated[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.AUDIT_NOT_FOUND, "Audit not found", { auditId });
      }
      return mapAuditRow(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  /** Test-only hard delete — not exported as a public product service. */
  async __dangerouslyDeleteForTests(auditId: string): Promise<void> {
    await this.db.delete(audits).where(eq(audits.id, auditId));
  }

  async countByStatus(status: AuditStatus): Promise<number> {
    const result = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(audits)
      .where(eq(audits.status, status));
    return result[0]?.count ?? 0;
  }

  /**
   * Bounded list of pending audits created before `createdBefore` (oldest first).
   * Used by queue recovery after Redis data loss — never returns terminal statuses.
   */
  async listPendingCreatedBefore(createdBefore: Date, limit: number): Promise<AuditDomain[]> {
    const safeLimit = Math.max(1, Math.min(Math.floor(limit), 100));
    try {
      const rows = await this.db
        .select()
        .from(audits)
        .where(and(eq(audits.status, "pending"), lt(audits.createdAt, createdBefore)))
        .orderBy(asc(audits.createdAt))
        .limit(safeLimit);
      return rows.map(mapAuditRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }
}
