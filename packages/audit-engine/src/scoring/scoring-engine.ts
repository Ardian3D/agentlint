import type { FindingDomain, ScoreBreakdown } from "@agentlint/shared";
import { SCORE_VERSION } from "../engine/versions.js";
import { gradeFromScore } from "./grade.js";
import { applyPenaltiesToCategories, applyScoreCaps, clampScore } from "./penalties.js";
import { CATEGORY_WEIGHTS } from "./score-model.js";
import { sortFindingsDeterministically } from "./confidence.js";
import type { Grade } from "@agentlint/shared";

export type ScoreAuditInput = {
  findings: FindingDomain[];
  /** True when no successful sample was collected. */
  unreachable?: boolean;
  scoreVersion?: string;
};

export type ScoreAuditOutput = {
  overallScore: number;
  grade: Grade;
  scoreBreakdown: ScoreBreakdown;
};

/**
 * Pure deterministic scoring (PRD §12).
 * Same findings → same score/grade regardless of input order.
 */
export function scoreAudit(input: ScoreAuditInput): ScoreAuditOutput {
  const findings = sortFindingsDeterministically(input.findings);
  const categories = applyPenaltiesToCategories(findings);

  const weightSum =
    CATEGORY_WEIGHTS.reliability +
    CATEGORY_WEIGHTS.api_correctness +
    CATEGORY_WEIGHTS.security_hygiene +
    CATEGORY_WEIGHTS.agent_usability +
    CATEGORY_WEIGHTS.marketplace_readiness;

  const weighted =
    (categories.reliability * CATEGORY_WEIGHTS.reliability +
      categories.apiCorrectness * CATEGORY_WEIGHTS.api_correctness +
      categories.securityHygiene * CATEGORY_WEIGHTS.security_hygiene +
      categories.agentUsability * CATEGORY_WEIGHTS.agent_usability +
      categories.marketplaceReadiness * CATEGORY_WEIGHTS.marketplace_readiness) /
    weightSum;

  const { score, capsApplied } = applyScoreCaps(weighted, findings, {
    unreachable: input.unreachable === true,
  });

  const scoreVersion = input.scoreVersion ?? SCORE_VERSION;
  const scoreBreakdown: ScoreBreakdown = {
    reliability: clampScore(categories.reliability),
    apiCorrectness: clampScore(categories.apiCorrectness),
    securityHygiene: clampScore(categories.securityHygiene),
    agentUsability: clampScore(categories.agentUsability),
    marketplaceReadiness: clampScore(categories.marketplaceReadiness),
    capsApplied,
    scoreVersion,
  };

  return {
    overallScore: score,
    grade: gradeFromScore(score),
    scoreBreakdown,
  };
}
