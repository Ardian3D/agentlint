import type { Confidence, FindingDomain } from "@agentlint/shared";

/**
 * Confidence is metadata only in Phase 4 (PRD does not reduce penalty by confidence).
 * Helpers keep assignment deterministic.
 */
export function defaultConfidenceForCheck(checkId: string): Confidence {
  if (checkId.startsWith("docs.") || checkId.includes("hint")) return "low";
  if (checkId.startsWith("observability.") || checkId.includes("consistent")) return "medium";
  return "high";
}

export function sortFindingsDeterministically(findings: FindingDomain[]): FindingDomain[] {
  return [...findings].sort((a, b) => {
    const byKey = a.findingKey.localeCompare(b.findingKey);
    if (byKey !== 0) return byKey;
    return a.checkId.localeCompare(b.checkId);
  });
}
