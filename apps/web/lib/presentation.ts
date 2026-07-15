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

/**
 * Visitor-facing AI advisory status line.
 * Distinct per lifecycle state — do not collapse failed/skipped/legacy into one phrase.
 * Operator diagnostics (error_code) stay server-side only.
 */
export function aiStatusLabel(status: PublicReportView["ai"]["status"]): string {
  switch (status) {
    case "completed":
      return "Advisory guidance available";
    case "pending":
      return "AI guidance is being prepared.";
    case "failed":
      return "AI guidance could not be generated. The deterministic audit remains complete.";
    case "skipped":
      return "AI guidance was not enabled for this audit.";
    case "not_requested":
      return "AI guidance is unavailable for this earlier report.";
    default:
      return "Advisory guidance";
  }
}

/** Short section body for non-completed states (single message; no nested duplicate). */
export function aiStatusDetail(status: PublicReportView["ai"]["status"]): string | null {
  switch (status) {
    case "pending":
      return "Refresh later to check. The deterministic score and findings above are already final.";
    case "failed":
      return "Optional advisory enrichment failed or timed out. Score, grade, findings, and readiness verdict are unchanged.";
    case "skipped":
      return "AI enrichment was disabled or skipped for this audit. Deterministic results remain complete.";
    case "not_requested":
      return "This report was finalized before AI enrichment ran, or no enrichment row was recorded. Re-audit if you need advisory guidance.";
    case "completed":
      return null;
    default:
      return null;
  }
}
