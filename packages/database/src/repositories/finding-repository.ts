import { eq } from "drizzle-orm";
import {
  DomainError,
  DomainErrorCode,
  findingDomainSchema,
  type FindingDomain,
  type FindingDomainInput,
} from "@agentlint/shared";
import type { Database } from "../client.js";
import { findings } from "../schema/findings.js";
import { mapFindingRow } from "../mappers.js";
import { mapDatabaseError } from "../utils/errors.js";
import { assertEvidenceSafe } from "../utils/redaction-guard.js";

export type CreateFindingInput = FindingDomainInput & {
  auditId: string;
};

export class FindingRepository {
  constructor(private readonly db: Database) {}

  async insertMany(
    inputs: CreateFindingInput[],
  ): Promise<Array<FindingDomain & { id: string; auditId: string }>> {
    if (inputs.length === 0) return [];
    try {
      const values = inputs.map((input) => {
        const domain = findingDomainSchema.parse(input);
        const evidence = assertEvidenceSafe(domain.evidence);
        if (domain.penalty < 0) {
          throw new DomainError(DomainErrorCode.INVALID_INPUT, "penalty must be non-negative");
        }
        return {
          auditId: input.auditId,
          findingKey: domain.findingKey,
          checkId: domain.checkId,
          severity: domain.severity,
          category: domain.category,
          title: domain.title,
          summary: domain.summary,
          evidence,
          remediation: domain.remediation,
          penalty: domain.penalty,
          confidence: domain.confidence,
          source: domain.source,
          references: domain.references ?? [],
        };
      });

      const inserted = await this.db.insert(findings).values(values).returning();
      return inserted.map(mapFindingRow);
    } catch (error) {
      if (error instanceof DomainError) throw error;
      throw mapDatabaseError(error);
    }
  }

  async findByAuditId(
    auditId: string,
  ): Promise<Array<FindingDomain & { id: string; auditId: string }>> {
    try {
      const rows = await this.db.select().from(findings).where(eq(findings.auditId, auditId));
      return rows.map(mapFindingRow);
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }
}
