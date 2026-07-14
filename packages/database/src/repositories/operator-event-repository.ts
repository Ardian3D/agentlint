import { desc } from "drizzle-orm";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import type { Database } from "../client.js";
import { operatorEvents } from "../schema/operator-events.js";
import { mapDatabaseError } from "../utils/errors.js";

export type OperatorEventResult = "ok" | "rejected" | "error" | "dry_run";

export type AppendOperatorEventInput = {
  eventType: string;
  operatorLabel: string;
  requestId?: string | null;
  objectType?: string | null;
  objectIdHash?: string | null;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  result?: OperatorEventResult;
  errorCode?: string | null;
};

export type OperatorEventRecord = {
  id: string;
  eventType: string;
  operatorLabel: string;
  requestId: string | null;
  objectType: string | null;
  objectIdHash: string | null;
  beforeState: Record<string, unknown>;
  afterState: Record<string, unknown>;
  result: string;
  errorCode: string | null;
  createdAt: string;
};

function mapRow(row: typeof operatorEvents.$inferSelect): OperatorEventRecord {
  return {
    id: row.id,
    eventType: row.eventType,
    operatorLabel: row.operatorLabel,
    requestId: row.requestId ?? null,
    objectType: row.objectType ?? null,
    objectIdHash: row.objectIdHash ?? null,
    beforeState: (row.beforeState ?? {}) as Record<string, unknown>,
    afterState: (row.afterState ?? {}) as Record<string, unknown>,
    result: row.result,
    errorCode: row.errorCode ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Append-only operator event log. No update/delete methods in production path.
 */
export class OperatorEventRepository {
  constructor(private readonly db: Database) {}

  async append(input: AppendOperatorEventInput): Promise<OperatorEventRecord> {
    try {
      const inserted = await this.db
        .insert(operatorEvents)
        .values({
          eventType: input.eventType.slice(0, 128),
          operatorLabel: input.operatorLabel.slice(0, 128),
          requestId: input.requestId?.slice(0, 128) ?? null,
          objectType: input.objectType?.slice(0, 64) ?? null,
          objectIdHash: input.objectIdHash?.slice(0, 128) ?? null,
          beforeState: input.beforeState ?? {},
          afterState: input.afterState ?? {},
          result: input.result ?? "ok",
          errorCode: input.errorCode?.slice(0, 64) ?? null,
        })
        .returning();
      const row = inserted[0];
      if (!row) {
        throw new DomainError(
          DomainErrorCode.DATABASE_UNAVAILABLE,
          "Failed to append operator event",
        );
      }
      return mapRow(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async listRecent(limit = 50): Promise<OperatorEventRecord[]> {
    try {
      const rows = await this.db
        .select()
        .from(operatorEvents)
        .orderBy(desc(operatorEvents.createdAt))
        .limit(Math.min(Math.max(limit, 1), 200));
      return rows.map(mapRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }
}
