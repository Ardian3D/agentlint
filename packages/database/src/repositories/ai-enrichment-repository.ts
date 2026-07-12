import { eq } from "drizzle-orm";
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
  createdAt: string;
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
    createdAt: row.createdAt.toISOString(),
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

      const inserted = await this.db
        .insert(aiEnrichments)
        .values({
          auditId: input.auditId,
          provider: input.provider,
          model: input.model,
          status: input.status ?? "pending",
          inputTokens: input.inputTokens ?? null,
          outputTokens: input.outputTokens ?? null,
          estimatedCostUsd: input.estimatedCostUsd ?? null,
          validatedOutput,
          errorCode: input.errorCode ?? null,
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

  async updateStatus(
    auditId: string,
    to: AiEnrichmentStatus,
    patch: {
      validatedOutput?: AiValidatedOutput | null;
      errorCode?: string | null;
      inputTokens?: number | null;
      outputTokens?: number | null;
      estimatedCostUsd?: string | null;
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

      const updated = await this.db
        .update(aiEnrichments)
        .set({
          status: to,
          ...(validatedOutput !== undefined ? { validatedOutput } : {}),
          ...(patch.errorCode !== undefined ? { errorCode: patch.errorCode } : {}),
          ...(patch.inputTokens !== undefined ? { inputTokens: patch.inputTokens } : {}),
          ...(patch.outputTokens !== undefined ? { outputTokens: patch.outputTokens } : {}),
          ...(patch.estimatedCostUsd !== undefined
            ? { estimatedCostUsd: patch.estimatedCostUsd }
            : {}),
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
