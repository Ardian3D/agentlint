import { eq } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  reportJsonSnapshotSchema,
  type ReportJsonSnapshot,
  type ReportVisibility,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { reports } from "../schema/reports.js";
import { mapReportRow } from "../mappers.js";
import { mapDatabaseError } from "../utils/errors.js";
import { hashBadgeToken } from "../utils/hashing.js";
import { generateBadgeToken, generatePublicSlug } from "../utils/public-slug.js";

export type ReportRecord = ReturnType<typeof mapReportRow>;

export type FinalizeReportInput = {
  auditId: string;
  reportSnapshot: ReportJsonSnapshot;
  visibility?: ReportVisibility;
  /** When true (default for public visibility), set publishedAt now. */
  publish?: boolean;
  /**
   * Optional opaque public slug. When omitted, a new 128-bit slug is generated.
   * Phase 6 passes the audit publicHandle so status and report share one token.
   */
  publicSlug?: string;
};

export type FinalizeReportResult = {
  report: ReportRecord;
  /** Raw badge token returned once; only the hash is stored. */
  badgeToken: string;
};

export class ReportRepository {
  constructor(
    private readonly db: Database,
    private readonly hashSecret: string,
  ) {}

  async findByAuditId(auditId: string): Promise<ReportRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(reports)
        .where(eq(reports.auditId, auditId))
        .limit(1);
      return rows[0] ? mapReportRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async findByPublicSlug(publicSlug: string): Promise<ReportRecord | null> {
    try {
      const rows = await this.db
        .select()
        .from(reports)
        .where(eq(reports.publicSlug, publicSlug))
        .limit(1);
      return rows[0] ? mapReportRow(rows[0]) : null;
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  /**
   * Finalize an immutable report snapshot.
   * Prefer ReportPersistenceService which also validates audit status.
   * This method inserts only and rejects duplicates via unique(audit_id).
   */
  async finalize(input: FinalizeReportInput): Promise<FinalizeReportResult> {
    try {
      const existing = await this.findByAuditId(input.auditId);
      if (existing) {
        throw new DomainError(
          DomainErrorCode.REPORT_ALREADY_FINALIZED,
          "Report already finalized for this audit",
          { auditId: input.auditId, reportId: existing.id },
        );
      }

      const snapshot = reportJsonSnapshotSchema.parse(input.reportSnapshot);
      if (snapshot.auditId !== input.auditId) {
        throw new DomainError(
          DomainErrorCode.INVALID_REPORT_SNAPSHOT,
          "Report snapshot auditId does not match",
        );
      }

      const publicSlug = input.publicSlug ?? generatePublicSlug();
      if (publicSlug.length < 16 || publicSlug.length > 128) {
        throw new DomainError(
          DomainErrorCode.INVALID_INPUT,
          "publicSlug must be between 16 and 128 characters",
        );
      }
      const badgeToken = generateBadgeToken();
      const badgeTokenHash = hashBadgeToken(this.hashSecret, badgeToken);
      const visibility = input.visibility ?? "unlisted";
      const publish = input.publish ?? visibility === "public";
      const publishedAt = publish ? new Date() : null;

      try {
        const inserted = await this.db
          .insert(reports)
          .values({
            auditId: input.auditId,
            publicSlug,
            visibility,
            badgeTokenHash,
            reportJson: snapshot,
            publishedAt,
          })
          .returning();

        const row = inserted[0];
        if (!row) {
          throw new DomainError(DomainErrorCode.DATABASE_UNAVAILABLE, "Failed to finalize report");
        }
        return { report: mapReportRow(row), badgeToken };
      } catch (error) {
        const mapped = mapDatabaseError(error);
        if (mapped.code === DomainErrorCode.CONFLICT) {
          throw new DomainError(
            DomainErrorCode.REPORT_ALREADY_FINALIZED,
            "Report already finalized for this audit",
            { auditId: input.auditId },
          );
        }
        throw mapped;
      }
    } catch (error) {
      if (error instanceof DomainError) throw error;
      if (error instanceof Error && error.name === "ZodError") {
        throw new DomainError(DomainErrorCode.INVALID_REPORT_SNAPSHOT, "Invalid report snapshot", {
          cause: error.message,
        });
      }
      throw mapDatabaseError(error);
    }
  }

  /**
   * Update visibility only — does not mutate report_json.
   */
  async updateVisibility(
    auditId: string,
    visibility: ReportVisibility,
    options: { publish?: boolean } = {},
  ): Promise<ReportRecord> {
    try {
      const existing = await this.findByAuditId(auditId);
      if (!existing) {
        throw new DomainError(DomainErrorCode.REPORT_NOT_FOUND, "Report not found", { auditId });
      }

      const shouldPublish = options.publish ?? visibility === "public";
      const publishedAt =
        shouldPublish && !existing.publishedAt
          ? new Date()
          : existing.publishedAt
            ? new Date(existing.publishedAt)
            : null;

      const updated = await this.db
        .update(reports)
        .set({
          visibility,
          publishedAt,
          updatedAt: new Date(),
        })
        .where(eq(reports.auditId, auditId))
        .returning();

      const row = updated[0];
      if (!row) {
        throw new DomainError(DomainErrorCode.REPORT_NOT_FOUND, "Report not found", { auditId });
      }
      return mapReportRow(row);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }
}
