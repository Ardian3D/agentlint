import type { FindingDomain } from "@agentlint/shared";
import { categoryToBreakdownKey } from "./score-model.js";

export type CategoryScores = {
  reliability: number;
  apiCorrectness: number;
  securityHygiene: number;
  agentUsability: number;
  marketplaceReadiness: number;
};

/** Start each category at 100; subtract unique finding penalties per category. */
export function applyPenaltiesToCategories(findings: FindingDomain[]): CategoryScores {
  const scores: CategoryScores = {
    reliability: 100,
    apiCorrectness: 100,
    securityHygiene: 100,
    agentUsability: 100,
    marketplaceReadiness: 100,
  };

  // Deduplicate by findingKey — same key does not penalize twice.
  const seen = new Set<string>();
  const ordered = [...findings].sort((a, b) => a.findingKey.localeCompare(b.findingKey));

  for (const f of ordered) {
    if (seen.has(f.findingKey)) continue;
    seen.add(f.findingKey);
    if (f.penalty <= 0) continue;
    const key = categoryToBreakdownKey(f.category);
    if (!key) continue;
    scores[key] = Math.max(0, scores[key] - f.penalty);
  }
  return scores;
}

/** PRD §12.5 score caps (+ score-v1.1 status consistency calibration). */
export function applyScoreCaps(
  score: number,
  findings: FindingDomain[],
  options: { unreachable?: boolean } = {},
): { score: number; capsApplied: string[] } {
  let result = score;
  const capsApplied: string[] = [];

  const critical = findings.filter((f) => f.severity === "critical").length;
  const high = findings.filter((f) => f.severity === "high").length;
  const secret = findings.some((f) => f.checkId.startsWith("security.secret_pattern"));
  const invalidJson = findings.some((f) => f.checkId.startsWith("response.json.valid"));
  const statusInconsistent = findings.some((f) => f.checkId === "http.status.consistent.v1");
  /** Repeated 5xx or success ratio < 50% — check elevates severity to high. */
  const statusInconsistentSevere = findings.some(
    (f) => f.checkId === "http.status.consistent.v1" && f.severity === "high",
  );

  if (options.unreachable) {
    result = Math.min(result, 40);
    capsApplied.push("unreachable_max_40");
  }
  if (critical > 0) {
    result = Math.min(result, 49);
    capsApplied.push("critical_max_49");
  }
  if (high >= 2) {
    result = Math.min(result, 69);
    capsApplied.push("two_high_max_69");
  }
  if (secret) {
    result = Math.min(result, 39);
    capsApplied.push("secret_leak_max_39");
  }
  if (invalidJson) {
    result = Math.min(result, 65);
    capsApplied.push("invalid_json_max_65");
  }
  // score-v1.1: inconsistent status cannot be "launch ready" (grade A).
  if (statusInconsistent) {
    result = Math.min(result, 89);
    capsApplied.push("status_inconsistent_max_89");
  }
  // score-v1.1: severe inconsistency (poor success ratio / repeated 5xx) → max grade C.
  if (statusInconsistentSevere) {
    result = Math.min(result, 79);
    capsApplied.push("status_inconsistent_severe_max_79");
  }

  return { score: clampScore(result), capsApplied };
}

export function clampScore(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}
