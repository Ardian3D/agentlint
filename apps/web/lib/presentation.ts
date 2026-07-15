/**
 * Presentation mapping for public report UI.
 * Does not mutate stored AI/finding records.
 */

import type { PublicFinding, PublicReportView, Severity } from "@agentlint/shared";

export {
  humanizeCategory,
  isOptionalImprovement,
  publicTerminalMessage,
  severityPresentationLabel,
  toPublicProductStatus,
} from "@agentlint/shared";

/**
 * Generic grade caption. Prefer gradeDescriptionForOutcome when endpoint
 * outcome is known so non-ready endpoints do not claim “strong readiness”.
 */
export function gradeDescription(grade: string): string {
  switch (grade) {
    case "A":
      return "Strong score";
    case "B":
      return "Good score with room to improve";
    case "C":
      return "Moderate score — address key findings";
    case "D":
      return "Limited score — prioritize fixes";
    case "F":
      return "Weak score — resolve critical issues first";
    default:
      return "Score grade";
  }
}

export function groupFindingsBySeverity(
  findings: PublicFinding[],
): { severity: Severity; findings: PublicFinding[] }[] {
  const order: Severity[] = ["critical", "high", "medium", "low", "info"];
  return order
    .map((severity) => ({
      severity,
      findings: findings.filter((f) => f.severity === severity),
    }))
    .filter((g) => g.findings.length > 0);
}

export function safeDisplayUrl(url: string, max = 64): string {
  if (url.length <= max) return url;
  return `${url.slice(0, max - 1)}…`;
}

export function shareReportPath(publicHandle: string): string {
  return `/reports/${encodeURIComponent(publicHandle)}`;
}

export function aiStatusLabel(status: PublicReportView["ai"]["status"]): string {
  switch (status) {
    case "completed":
      return "Advisory guidance available";
    case "pending":
      return "Advisory guidance is still being prepared";
    case "failed":
      return "Advisory guidance unavailable";
    case "skipped":
      return "Advisory guidance not generated";
    case "not_requested":
      return "Advisory guidance not requested";
    default:
      return "Advisory guidance";
  }
}
