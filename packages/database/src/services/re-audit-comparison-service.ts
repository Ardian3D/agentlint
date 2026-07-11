import { and, desc, eq, ne } from "drizzle-orm";
import type { AuditDomain, FindingDomain } from "@agentlint/shared";
import type { Database } from "../client.js";
import { mapAuditRow } from "../mappers.js";
import { AuditRepository } from "../repositories/audit-repository.js";
import { FindingRepository } from "../repositories/finding-repository.js";
import { audits as auditsTable } from "../schema/audits.js";

export type AuditComparison = {
  previousAuditId: string | null;
  currentAuditId: string;
  scoreDelta: number | null;
  resolvedFindingKeys: string[];
  newFindingKeys: string[];
  unchangedFindingKeys: string[];
};

/**
 * Pure comparison helpers plus DB-backed previous-audit lookup.
 * Never mutates historical audits or auto-publishes target history.
 */
export class ReAuditComparisonService {
  constructor(
    private readonly db: Database,
    private readonly hashSecret: string,
  ) {}

  async compareWithPrevious(currentAuditId: string): Promise<AuditComparison> {
    return compareWithPreviousCompleted(this.db, this.hashSecret, currentAuditId);
  }
}

export function compareAudits(
  current: Pick<AuditDomain, "id" | "overallScore">,
  currentFindings: Array<Pick<FindingDomain, "findingKey">>,
  previous: Pick<AuditDomain, "id" | "overallScore"> | null,
  previousFindings: Array<Pick<FindingDomain, "findingKey">>,
): AuditComparison {
  const currentKeys = new Set(currentFindings.map((f) => f.findingKey));
  const previousKeys = new Set(previousFindings.map((f) => f.findingKey));

  const resolvedFindingKeys: string[] = [];
  const newFindingKeys: string[] = [];
  const unchangedFindingKeys: string[] = [];

  for (const key of previousKeys) {
    if (currentKeys.has(key)) {
      unchangedFindingKeys.push(key);
    } else {
      resolvedFindingKeys.push(key);
    }
  }
  for (const key of currentKeys) {
    if (!previousKeys.has(key)) {
      newFindingKeys.push(key);
    }
  }

  resolvedFindingKeys.sort();
  newFindingKeys.sort();
  unchangedFindingKeys.sort();

  let scoreDelta: number | null = null;
  if (previous && current.overallScore != null && previous.overallScore != null) {
    scoreDelta = current.overallScore - previous.overallScore;
  }

  return {
    previousAuditId: previous?.id ?? null,
    currentAuditId: current.id,
    scoreDelta,
    resolvedFindingKeys,
    newFindingKeys,
    unchangedFindingKeys,
  };
}

/**
 * Compare a completed audit against the immediately previous completed audit
 * for the same target. Excludes the current audit from the previous selection.
 */
export async function compareWithPreviousCompleted(
  db: Database,
  hashSecret: string,
  currentAuditId: string,
): Promise<AuditComparison> {
  const audits = new AuditRepository(db, hashSecret);
  const findings = new FindingRepository(db);
  const current = await audits.findById(currentAuditId);
  if (!current) {
    return {
      previousAuditId: null,
      currentAuditId,
      scoreDelta: null,
      resolvedFindingKeys: [],
      newFindingKeys: [],
      unchangedFindingKeys: [],
    };
  }

  const rows = await db
    .select()
    .from(auditsTable)
    .where(
      and(
        eq(auditsTable.targetId, current.targetId),
        eq(auditsTable.status, "completed"),
        ne(auditsTable.id, current.id),
      ),
    )
    .orderBy(desc(auditsTable.completedAt), desc(auditsTable.createdAt))
    .limit(1);

  const previous = rows[0] ? mapAuditRow(rows[0]) : null;
  const currentFindings = await findings.findByAuditId(current.id);
  const previousFindings = previous ? await findings.findByAuditId(previous.id) : [];
  return compareAudits(current, currentFindings, previous, previousFindings);
}
