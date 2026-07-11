import { eq } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  usageEventNameSchema,
  usageEventPropertiesSchema,
  type UsageEventName,
  type UsageEventProperties,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { usageEvents } from "../schema/usage-events.js";
import { mapDatabaseError } from "../utils/errors.js";

export type AppendUsageEventInput = {
  auditId?: string | null;
  eventName: UsageEventName | string;
  properties?: UsageEventProperties;
};

export type UsageEventRecord = {
  id: string;
  auditId: string | null;
  eventName: string;
  properties: UsageEventProperties;
  createdAt: string;
};

function mapUsage(row: typeof usageEvents.$inferSelect): UsageEventRecord {
  return {
    id: row.id,
    auditId: row.auditId,
    eventName: row.eventName,
    properties: usageEventPropertiesSchema.parse(row.properties ?? {}),
    createdAt: row.createdAt.toISOString(),
  };
}

export class UsageEventRepository {
  constructor(private readonly db: Database) {}

  async append(input: AppendUsageEventInput): Promise<UsageEventRecord> {
    try {
      const eventName = usageEventNameSchema.parse(input.eventName);
      const properties = usageEventPropertiesSchema.parse(input.properties ?? {});
      const inserted = await this.db
        .insert(usageEvents)
        .values({
          auditId: input.auditId ?? null,
          eventName,
          properties,
        })
        .returning();
      const row = inserted[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.DATABASE_UNAVAILABLE, "Failed to append usage event");
      }
      return mapUsage(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findByAuditId(auditId: string): Promise<UsageEventRecord[]> {
    try {
      const rows = await this.db.select().from(usageEvents).where(eq(usageEvents.auditId, auditId));
      return rows.map(mapUsage);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }
}
