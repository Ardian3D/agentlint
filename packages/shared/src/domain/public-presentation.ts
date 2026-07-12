/**
 * Presentation helpers for public product surfaces.
 * Pure mapping — does not mutate stored findings or AI output.
 */

import type { Severity } from "./enums.js";

/** Human labels for severity. `info` is optional improvement, not urgent. */
export function severityPresentationLabel(severity: Severity): string {
  switch (severity) {
    case "critical":
      return "Critical";
    case "high":
      return "High priority";
    case "medium":
      return "Medium priority";
    case "low":
      return "Low priority";
    case "info":
      return "Optional improvement";
    default:
      return "Finding";
  }
}

export function isOptionalImprovement(severity: Severity): boolean {
  return severity === "info";
}

/** Soften internal jargon for general UI copy. */
export function humanizeCategory(category: string): string {
  switch (category) {
    case "reliability":
      return "Reliability";
    case "api_correctness":
      return "API correctness";
    case "security_hygiene":
      return "Security hygiene";
    case "agent_usability":
      return "Agent usability";
    case "marketplace_readiness":
      return "Marketplace readiness";
    case "payment_readiness":
      return "Payment readiness";
    default:
      return category.replace(/_/g, " ");
  }
}

/**
 * Prefer "affected endpoint" over always saying "health endpoint"
 * for general presentation (does not rewrite stored finding text).
 */
export function endpointPresentationLabel(preferred?: string): string {
  if (preferred && preferred.trim()) return preferred.trim();
  return "Affected endpoint";
}

/** Map internal audit status to public product status. */
export function toPublicProductStatus(
  auditStatus: string,
): "processing" | "completed" | "failed" | "rejected" | "timed_out" {
  switch (auditStatus) {
    case "pending":
    case "running":
      return "processing";
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "rejected":
      return "rejected";
    case "timed_out":
      return "timed_out";
    default:
      return "failed";
  }
}

/** User-facing terminal state messages (no internal error detail). */
export function publicTerminalMessage(
  status: "rejected" | "timed_out" | "failed" | "processing" | "completed",
): string {
  switch (status) {
    case "rejected":
      return "Target cannot be audited under public-target safety policy.";
    case "timed_out":
      return "Audit did not complete within the safe time limit.";
    case "failed":
      return "Audit could not be completed. No unsafe retry occurred.";
    case "processing":
      return "Audit is in progress.";
    case "completed":
      return "Audit completed.";
    default:
      return "Audit status unavailable.";
  }
}

/** Prefix-only logging helper — never log full share tokens. */
export function publicHandleLogPrefix(handle: string, visible = 6): string {
  if (!handle || handle.length <= visible) return "[handle]";
  return `${handle.slice(0, visible)}…`;
}
