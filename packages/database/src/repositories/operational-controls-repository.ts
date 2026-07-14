import { eq, sql } from "drizzle-orm";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import type { Database } from "../client.js";
import { operationalControls } from "../schema/operational-controls.js";
import { mapDatabaseError } from "../utils/errors.js";

export type OperationalControlsRecord = {
  id: number;
  acceptNewFreeAudits: boolean;
  acceptNewPaidAudits: boolean;
  executeQueuedAudits: boolean;
  aiEnrichmentEnabled: boolean;
  paymentIntakeEnabled: boolean;
  maintenanceMessage: string | null;
  version: number;
  updatedAt: string;
  updatedBy: string;
};

export type OperationalControlsPatch = {
  acceptNewFreeAudits?: boolean;
  acceptNewPaidAudits?: boolean;
  executeQueuedAudits?: boolean;
  aiEnrichmentEnabled?: boolean;
  paymentIntakeEnabled?: boolean;
  /** null clears the message */
  maintenanceMessage?: string | null;
};

function mapRow(row: typeof operationalControls.$inferSelect): OperationalControlsRecord {
  return {
    id: row.id,
    acceptNewFreeAudits: row.acceptNewFreeAudits,
    acceptNewPaidAudits: row.acceptNewPaidAudits,
    executeQueuedAudits: row.executeQueuedAudits,
    aiEnrichmentEnabled: row.aiEnrichmentEnabled,
    paymentIntakeEnabled: row.paymentIntakeEnabled,
    maintenanceMessage: row.maintenanceMessage ?? null,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

const DEFAULT_CONTROLS: Omit<OperationalControlsRecord, "updatedAt"> & { updatedAt?: string } = {
  id: 1,
  acceptNewFreeAudits: true,
  acceptNewPaidAudits: true,
  executeQueuedAudits: true,
  aiEnrichmentEnabled: true,
  paymentIntakeEnabled: true,
  maintenanceMessage: null,
  version: 1,
  updatedBy: "system",
};

export class OperationalControlsRepository {
  constructor(private readonly db: Database) {}

  /** Ensure singleton row exists (idempotent). */
  async ensureDefault(): Promise<OperationalControlsRecord> {
    try {
      const existing = await this.get();
      if (existing) return existing;
      const inserted = await this.db
        .insert(operationalControls)
        .values({
          id: 1,
          acceptNewFreeAudits: true,
          acceptNewPaidAudits: true,
          executeQueuedAudits: true,
          aiEnrichmentEnabled: true,
          paymentIntakeEnabled: true,
          maintenanceMessage: null,
          version: 1,
          updatedBy: "system",
        })
        .onConflictDoNothing()
        .returning();
      if (inserted[0]) return mapRow(inserted[0]);
      const after = await this.get();
      if (after) return after;
      return {
        ...DEFAULT_CONTROLS,
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async get(): Promise<OperationalControlsRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(operationalControls)
        .where(eq(operationalControls.id, 1))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * CAS update: only applies when expectedVersion matches current version.
   * Returns null on version conflict (caller should fail closed / retry read).
   */
  async updateIfVersion(
    expectedVersion: number,
    patch: OperationalControlsPatch,
    updatedBy: string,
  ): Promise<OperationalControlsRecord | null> {
    try {
      const setValues: Record<string, unknown> = {
        version: sql`${operationalControls.version} + 1`,
        updatedAt: new Date(),
        updatedBy: updatedBy.slice(0, 128),
      };
      if (patch.acceptNewFreeAudits !== undefined) {
        setValues.acceptNewFreeAudits = patch.acceptNewFreeAudits;
      }
      if (patch.acceptNewPaidAudits !== undefined) {
        setValues.acceptNewPaidAudits = patch.acceptNewPaidAudits;
      }
      if (patch.executeQueuedAudits !== undefined) {
        setValues.executeQueuedAudits = patch.executeQueuedAudits;
      }
      if (patch.aiEnrichmentEnabled !== undefined) {
        setValues.aiEnrichmentEnabled = patch.aiEnrichmentEnabled;
      }
      if (patch.paymentIntakeEnabled !== undefined) {
        setValues.paymentIntakeEnabled = patch.paymentIntakeEnabled;
      }
      if (patch.maintenanceMessage !== undefined) {
        setValues.maintenanceMessage =
          patch.maintenanceMessage === null ? null : patch.maintenanceMessage.slice(0, 500);
      }

      const updated = await this.db
        .update(operationalControls)
        .set(setValues)
        .where(
          sql`${operationalControls.id} = 1 AND ${operationalControls.version} = ${expectedVersion}`,
        )
        .returning();

      if (!updated[0]) return null;
      return mapRow(updated[0]);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }
}

export { DomainErrorCode };
