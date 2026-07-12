import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  aiValidatedOutputSchema,
  canTransitionAiEnrichmentStatus,
  type AiEnrichmentStatus,
  type AiValidatedOutput,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { aiEnrichments } from "../schema/ai-enrichments.js";
import { mapDatabaseError } from "../utils/errors.js";

/** Default lease duration for a pending enrichment claim (ms). */
export const DEFAULT_AI_CLAIM_LEASE_MS = 120_000;

export type CreateAiEnrichmentInput = {
  auditId: string;
  provider: string;
  model: string;
  status?: AiEnrichmentStatus;
  inputTokens?: number | null;
  outputTokens?: number | null;
  estimatedCostUsd?: string | null;
  validatedOutput?: AiValidatedOutput | null;
  errorCode?: string | null;
  /** When creating as pending, optionally set claim lease immediately. */
  claimLeaseMs?: number;
  attemptCount?: number;
};

export type AiEnrichmentRecord = {
  id: string;
  auditId: string;
  provider: string;
  model: string;
  status: AiEnrichmentStatus;
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostUsd: string | null;
  validatedOutput: AiValidatedOutput | null;
  errorCode: string | null;
  claimedAt: string | null;
  leaseExpiresAt: string | null;
  attemptCount: number;
  createdAt: string;
  updatedAt: string;
};

/**
 * Result of an atomic claim attempt.
 * Only `claimed: true` authorizes the caller to invoke the AI provider.
 */
export type AiClaimResult = {
  claimed: boolean;
  record: AiEnrichmentRecord;
  reason:
    | "created"
    | "reclaimed_stale"
    | "force_retry"
    | "already_completed"
    | "already_failed"
    | "already_skipped"
    | "held_by_other"
    | "race_lost";
};

export type ClaimAiEnrichmentInput = {
  auditId: string;
  provider: string;
  model: string;
  /** When true, attempt CAS from failed/skipped → pending with new lease. */
  forceRetry?: boolean;
  /** Lease duration in ms (default 120s). */
  leaseMs?: number;
  /** Injected clock for tests. */
  now?: Date;
};

function mapAi(row: typeof aiEnrichments.$inferSelect): AiEnrichmentRecord {
  return {
    id: row.id,
    auditId: row.auditId,
    provider: row.provider,
    model: row.model,
    status: row.status,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    estimatedCostUsd: row.estimatedCostUsd != null ? String(row.estimatedCostUsd) : null,
    validatedOutput: row.validatedOutput
      ? aiValidatedOutputSchema.parse(row.validatedOutput)
      : null,
    errorCode: row.errorCode,
    claimedAt: row.claimedAt ? row.claimedAt.toISOString() : null,
    leaseExpiresAt: row.leaseExpiresAt ? row.leaseExpiresAt.toISOString() : null,
    attemptCount: row.attemptCount ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function parseValidatedOutput(value: AiValidatedOutput): AiValidatedOutput {
  const parsed = aiValidatedOutputSchema.safeParse(value);
  if (!parsed.success) {
    throw new DomainError(
      DomainErrorCode.INVALID_INPUT,
      "AI validated_output failed schema validation",
    );
  }
  return parsed.data;
}

function leaseBounds(now: Date, leaseMs: number): { claimedAt: Date; leaseExpiresAt: Date } {
  const claimedAt = new Date(now.getTime());
  const leaseExpiresAt = new Date(now.getTime() + leaseMs);
  return { claimedAt, leaseExpiresAt };
}

export class AiEnrichmentRepository {
  constructor(private readonly db: Database) {}

  async create(input: CreateAiEnrichmentInput): Promise<AiEnrichmentRecord> {
    try {
      if (input.inputTokens != null && input.inputTokens < 0) {
        throw new DomainError(DomainErrorCode.INVALID_INPUT, "inputTokens must be non-negative");
      }
      if (input.outputTokens != null && input.outputTokens < 0) {
        throw new DomainError(DomainErrorCode.INVALID_INPUT, "outputTokens must be non-negative");
      }
      if (input.estimatedCostUsd != null && Number(input.estimatedCostUsd) < 0) {
        throw new DomainError(
          DomainErrorCode.INVALID_INPUT,
          "estimatedCostUsd must be non-negative",
        );
      }
      const validatedOutput = input.validatedOutput
        ? parseValidatedOutput(input.validatedOutput)
        : null;

      const status = input.status ?? "pending";
      const now = new Date();
      let claimedAt: Date | null = null;
      let leaseExpiresAt: Date | null = null;
      let attemptCount = input.attemptCount ?? 0;
      if (status === "pending" && input.claimLeaseMs != null) {
        const bounds = leaseBounds(now, input.claimLeaseMs);
        claimedAt = bounds.claimedAt;
        leaseExpiresAt = bounds.leaseExpiresAt;
        if (input.attemptCount == null) {
          attemptCount = 1;
        }
      }

      const inserted = await this.db
        .insert(aiEnrichments)
        .values({
          auditId: input.auditId,
          provider: input.provider,
          model: input.model,
          status,
          inputTokens: input.inputTokens ?? null,
          outputTokens: input.outputTokens ?? null,
          estimatedCostUsd: input.estimatedCostUsd ?? null,
          validatedOutput,
          errorCode: input.errorCode ?? null,
          claimedAt,
          leaseExpiresAt,
          attemptCount,
          updatedAt: now,
        })
        .returning();
      const row = inserted[0];
      if (!row) {
        throw new DomainError(
          DomainErrorCode.DATABASE_UNAVAILABLE,
          "Failed to create AI enrichment",
        );
      }
      return mapAi(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findByAuditId(auditId: string): Promise<AiEnrichmentRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(aiEnrichments)
        .where(eq(aiEnrichments.auditId, auditId))
        .limit(1);
      return rows[0] ? mapAi(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * Atomic cross-process claim. Exactly one worker gets `claimed: true` for a
   * given audit at a time (while lease is active).
   *
   * Paths:
   * 1. INSERT pending with lease (no existing row)
   * 2. Reclaim stale pending (lease null or expired)
   * 3. Force-retry CAS: failed|skipped → pending with new lease
   * 4. Otherwise return existing without claim
   *
   * Does not hold a transaction open across provider HTTP calls.
   */
  async claimForEnrichment(input: ClaimAiEnrichmentInput): Promise<AiClaimResult> {
    const leaseMs = input.leaseMs ?? DEFAULT_AI_CLAIM_LEASE_MS;
    const now = input.now ?? new Date();
    const { claimedAt, leaseExpiresAt } = leaseBounds(now, leaseMs);

    try {
      // Path 1: insert new pending claim
      try {
        const inserted = await this.db
          .insert(aiEnrichments)
          .values({
            auditId: input.auditId,
            provider: input.provider,
            model: input.model,
            status: "pending",
            claimedAt,
            leaseExpiresAt,
            attemptCount: 1,
            errorCode: null,
            validatedOutput: null,
            updatedAt: now,
          })
          .returning();
        const row = inserted[0];
        if (row) {
          return { claimed: true, record: mapAi(row), reason: "created" };
        }
      } catch (error) {
        const mapped = mapDatabaseError(error);
        if (mapped.code !== DomainErrorCode.CONFLICT) {
          throw mapped;
        }
        // Unique conflict — fall through to reclaim / observe existing
      }

      // Path 3: force retry failed/skipped → pending (CAS)
      if (input.forceRetry) {
        const forceUpdated = await this.db
          .update(aiEnrichments)
          .set({
            status: "pending",
            provider: input.provider,
            model: input.model,
            claimedAt,
            leaseExpiresAt,
            errorCode: null,
            validatedOutput: null,
            inputTokens: null,
            outputTokens: null,
            estimatedCostUsd: null,
            attemptCount: sql`${aiEnrichments.attemptCount} + 1`,
            updatedAt: now,
          })
          .where(
            and(
              eq(aiEnrichments.auditId, input.auditId),
              or(eq(aiEnrichments.status, "failed"), eq(aiEnrichments.status, "skipped")),
            ),
          )
          .returning();
        const forced = forceUpdated[0];
        if (forced) {
          return { claimed: true, record: mapAi(forced), reason: "force_retry" };
        }
      }

      // Path 2: reclaim stale pending lease (null or expired only — active lease never stolen)
      const reclaimed = await this.db
        .update(aiEnrichments)
        .set({
          provider: input.provider,
          model: input.model,
          claimedAt,
          leaseExpiresAt,
          errorCode: null,
          attemptCount: sql`${aiEnrichments.attemptCount} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(aiEnrichments.auditId, input.auditId),
            eq(aiEnrichments.status, "pending"),
            or(isNull(aiEnrichments.leaseExpiresAt), lt(aiEnrichments.leaseExpiresAt, now)),
          ),
        )
        .returning();
      const stale = reclaimed[0];
      if (stale) {
        return { claimed: true, record: mapAi(stale), reason: "reclaimed_stale" };
      }

      // Observe current row — no claim
      const existing = await this.findByAuditId(input.auditId);
      if (!existing) {
        return {
          claimed: false,
          record: {
            id: "",
            auditId: input.auditId,
            provider: input.provider,
            model: input.model,
            status: "pending",
            inputTokens: null,
            outputTokens: null,
            estimatedCostUsd: null,
            validatedOutput: null,
            errorCode: null,
            claimedAt: null,
            leaseExpiresAt: null,
            attemptCount: 0,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
          },
          reason: "race_lost",
        };
      }

      if (existing.status === "completed") {
        return { claimed: false, record: existing, reason: "already_completed" };
      }
      if (existing.status === "failed") {
        return { claimed: false, record: existing, reason: "already_failed" };
      }
      if (existing.status === "skipped") {
        return { claimed: false, record: existing, reason: "already_skipped" };
      }
      // Active pending held by another worker
      return { claimed: false, record: existing, reason: "held_by_other" };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async updateStatus(
    auditId: string,
    to: AiEnrichmentStatus,
    patch: {
      validatedOutput?: AiValidatedOutput | null;
      errorCode?: string | null;
      inputTokens?: number | null;
      outputTokens?: number | null;
      estimatedCostUsd?: string | null;
      provider?: string;
      model?: string;
      /** When completing/failing/skipping, clear lease by default. */
      clearLease?: boolean;
    } = {},
  ): Promise<AiEnrichmentRecord> {
    try {
      const current = await this.findByAuditId(auditId);
      if (!current) {
        throw new DomainError(DomainErrorCode.NOT_FOUND, "AI enrichment not found", { auditId });
      }
      if (!canTransitionAiEnrichmentStatus(current.status, to)) {
        throw new DomainError(
          DomainErrorCode.INVALID_STATE_TRANSITION,
          `Invalid AI enrichment status transition: ${current.status} → ${to}`,
        );
      }

      const validatedOutput =
        patch.validatedOutput === undefined
          ? undefined
          : patch.validatedOutput
            ? parseValidatedOutput(patch.validatedOutput)
            : null;

      const clearLease = patch.clearLease !== false && to !== "pending";
      const now = new Date();

      const updated = await this.db
        .update(aiEnrichments)
        .set({
          status: to,
          updatedAt: now,
          ...(validatedOutput !== undefined ? { validatedOutput } : {}),
          ...(patch.errorCode !== undefined ? { errorCode: patch.errorCode } : {}),
          ...(patch.inputTokens !== undefined ? { inputTokens: patch.inputTokens } : {}),
          ...(patch.outputTokens !== undefined ? { outputTokens: patch.outputTokens } : {}),
          ...(patch.estimatedCostUsd !== undefined
            ? { estimatedCostUsd: patch.estimatedCostUsd }
            : {}),
          ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
          ...(patch.model !== undefined ? { model: patch.model } : {}),
          ...(clearLease ? { claimedAt: null, leaseExpiresAt: null } : {}),
        })
        .where(eq(aiEnrichments.auditId, auditId))
        .returning();

      const row = updated[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.NOT_FOUND, "AI enrichment not found", { auditId });
      }
      return mapAi(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  /**
   * Test helper: force an active or expired lease without going through claim.
   */
  async setLeaseForTests(
    auditId: string,
    lease: { claimedAt: Date | null; leaseExpiresAt: Date | null },
  ): Promise<AiEnrichmentRecord> {
    try {
      const updated = await this.db
        .update(aiEnrichments)
        .set({
          claimedAt: lease.claimedAt,
          leaseExpiresAt: lease.leaseExpiresAt,
          updatedAt: new Date(),
        })
        .where(eq(aiEnrichments.auditId, auditId))
        .returning();
      const row = updated[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.NOT_FOUND, "AI enrichment not found", { auditId });
      }
      return mapAi(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }
}
