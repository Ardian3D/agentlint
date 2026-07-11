import { eq } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  redirectChainSchema,
  responseShapeSchema,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { auditRuns } from "../schema/audit-runs.js";
import { mapDatabaseError } from "../utils/errors.js";
import { assertNoCredentialsInUrl } from "../utils/redaction-guard.js";

export type CreateAuditRunInput = {
  auditId: string;
  /** Zero-based sample index. */
  sampleIndex: number;
  statusCode?: number | null;
  contentType?: string | null;
  responseBytes?: number | null;
  dnsMs?: number | null;
  ttfbMs?: number | null;
  totalMs?: number | null;
  responseShape?: unknown;
  redirectChain?: unknown;
  errorCode?: string | null;
};

export type AuditRunRecord = {
  id: string;
  auditId: string;
  sampleIndex: number;
  statusCode: number | null;
  contentType: string | null;
  responseBytes: number | null;
  dnsMs: number | null;
  ttfbMs: number | null;
  totalMs: number | null;
  responseShape: unknown;
  redirectChain: unknown;
  errorCode: string | null;
  createdAt: string;
};

function mapRun(row: typeof auditRuns.$inferSelect): AuditRunRecord {
  return {
    id: row.id,
    auditId: row.auditId,
    sampleIndex: row.sampleIndex,
    statusCode: row.statusCode,
    contentType: row.contentType,
    responseBytes: row.responseBytes,
    dnsMs: row.dnsMs,
    ttfbMs: row.ttfbMs,
    totalMs: row.totalMs,
    responseShape: row.responseShape,
    redirectChain: row.redirectChain,
    errorCode: row.errorCode,
    createdAt: row.createdAt.toISOString(),
  };
}

function validateRunInput(input: CreateAuditRunInput): void {
  if (input.sampleIndex < 0) {
    throw new DomainError(DomainErrorCode.INVALID_INPUT, "sampleIndex must be >= 0");
  }
  for (const [name, value] of [
    ["responseBytes", input.responseBytes],
    ["dnsMs", input.dnsMs],
    ["ttfbMs", input.ttfbMs],
    ["totalMs", input.totalMs],
  ] as const) {
    if (value != null && value < 0) {
      throw new DomainError(DomainErrorCode.INVALID_INPUT, `${name} must be non-negative`);
    }
  }

  if (input.responseShape != null) {
    responseShapeSchema.parse(input.responseShape);
  }
  if (input.redirectChain != null) {
    const chain = redirectChainSchema.parse(input.redirectChain);
    for (const hop of chain) {
      assertNoCredentialsInUrl(hop.url);
    }
  }
}

export class AuditRunRepository {
  constructor(private readonly db: Database) {}

  async insertMany(inputs: CreateAuditRunInput[]): Promise<AuditRunRecord[]> {
    if (inputs.length === 0) return [];
    try {
      for (const input of inputs) {
        validateRunInput(input);
      }
      const inserted = await this.db
        .insert(auditRuns)
        .values(
          inputs.map((input) => ({
            auditId: input.auditId,
            sampleIndex: input.sampleIndex,
            statusCode: input.statusCode ?? null,
            contentType: input.contentType ?? null,
            responseBytes: input.responseBytes ?? null,
            dnsMs: input.dnsMs ?? null,
            ttfbMs: input.ttfbMs ?? null,
            totalMs: input.totalMs ?? null,
            responseShape: input.responseShape ?? null,
            redirectChain: input.redirectChain ?? null,
            errorCode: input.errorCode ?? null,
          })),
        )
        .returning();
      return inserted.map(mapRun);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findByAuditId(auditId: string): Promise<AuditRunRecord[]> {
    try {
      const rows = await this.db.select().from(auditRuns).where(eq(auditRuns.auditId, auditId));
      return rows.map(mapRun).sort((a, b) => a.sampleIndex - b.sampleIndex);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }
}
