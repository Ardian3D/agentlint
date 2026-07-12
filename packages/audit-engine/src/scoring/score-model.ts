import type { FindingCategory } from "@agentlint/shared";
import { SCORE_VERSION } from "../engine/versions.js";

/** PRD §12.1 category weights (sum = 100). */
export const CATEGORY_WEIGHTS: Record<FindingCategory, number> = {
  reliability: 25,
  api_correctness: 20,
  security_hygiene: 25,
  agent_usability: 15,
  marketplace_readiness: 15,
  /** Payment readiness is Phase 7; weight 0 in Phase 4 deterministic scoring. */
  payment_readiness: 0,
};

export const SCORE_MODEL = {
  version: SCORE_VERSION,
  weights: CATEGORY_WEIGHTS,
  /** Soft latency threshold for median totalMs (ms). */
  latencySoftMs: 2000,
  latencyHardMs: 8000,
} as const;

/** Map finding category to scoreBreakdown field name. */
export function categoryToBreakdownKey(
  category: FindingCategory,
):
  | "reliability"
  | "apiCorrectness"
  | "securityHygiene"
  | "agentUsability"
  | "marketplaceReadiness"
  | null {
  switch (category) {
    case "reliability":
      return "reliability";
    case "api_correctness":
      return "apiCorrectness";
    case "security_hygiene":
      return "securityHygiene";
    case "agent_usability":
      return "agentUsability";
    case "marketplace_readiness":
      return "marketplaceReadiness";
    default:
      return null;
  }
}
