/**
 * Web presentation helpers for readiness verdict vs response hygiene score.
 * Pure mapping — web does not re-derive verdict from raw HTTP status alone.
 */

import type {
  PublicEndpointOutcomeView,
  PublicReportView,
  ReadinessVerdict,
} from "@agentlint/shared";
import { readinessVerdictLabel } from "@agentlint/shared";

export function verdictBadgeVariant(
  verdict: ReadinessVerdict,
): "lime" | "warning" | "danger" | "muted" {
  switch (verdict) {
    case "ready":
      return "lime";
    case "ready_with_attention":
    case "protected":
    case "temporarily_unavailable":
      return "warning";
    case "not_ready":
    case "blocked_for_safety":
      return "danger";
    case "unknown":
    default:
      return "muted";
  }
}

export function isReadyLikeVerdict(verdict: ReadinessVerdict): boolean {
  return verdict === "ready" || verdict === "ready_with_attention";
}

export function scoreProductLabel(
  scoreLabel: PublicEndpointOutcomeView["scoreLabel"] | undefined,
): string {
  if (scoreLabel === "response_hygiene") return "Response hygiene";
  return "Readiness score";
}

export function gradeSecondaryLabel(
  grade: string,
  scoreLabel: PublicEndpointOutcomeView["scoreLabel"] | undefined,
): string {
  if (scoreLabel === "response_hygiene") {
    return `Response hygiene grade ${grade}`;
  }
  return `Readiness grade ${grade}`;
}

/**
 * Avoid "Strong readiness" language when the endpoint is not ready.
 */
export function gradeDescriptionForOutcome(
  grade: string,
  scoreLabel: PublicEndpointOutcomeView["scoreLabel"] | undefined,
): string {
  if (scoreLabel === "response_hygiene") {
    switch (grade) {
      case "A":
        return "Strong response hygiene (not a readiness claim)";
      case "B":
        return "Good response hygiene with room to improve";
      case "C":
        return "Moderate response hygiene — address key findings";
      case "D":
        return "Limited response hygiene — prioritize fixes";
      case "F":
        return "Weak response hygiene — resolve critical issues first";
      default:
        return "Response hygiene grade";
    }
  }
  switch (grade) {
    case "A":
      return "Strong readiness";
    case "B":
      return "Good readiness with room to improve";
    case "C":
      return "Moderate readiness — address key findings";
    case "D":
      return "Limited readiness — prioritize fixes";
    case "F":
      return "Not ready — resolve critical issues first";
    default:
      return "Score grade";
  }
}

export function reportShareSummary(report: PublicReportView): string {
  const outcome = report.endpointOutcome;
  if (!report.score || !outcome) {
    return "AgentLint audit report";
  }
  const verdict = readinessVerdictLabel(outcome.readinessVerdict).toUpperCase();
  const status = outcome.httpStatusLabel ?? outcome.outcomeLabel;
  const scorePart =
    outcome.scoreLabel === "response_hygiene"
      ? `Response hygiene: ${report.score.overall}/100 · Grade ${report.score.grade}`
      : `Readiness score: ${report.score.overall}/100 · Grade ${report.score.grade}`;
  return `${verdict} — ${status}. ${scorePart}`;
}

export { readinessVerdictLabel };
