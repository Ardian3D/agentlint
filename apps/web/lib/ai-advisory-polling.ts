/**
 * Bounded client-side polling for optional AI advisory status.
 *
 * - Polls the public report READ endpoint only (never re-enrich / provider / rescan).
 * - One logical loop per mounted report; overlapping requests prevented by the caller.
 * - Stops on terminal AI status or after a max client window (~45s).
 */

import type { PublicAiView } from "@agentlint/shared";

/** Fixed interval between pending status reads. */
export const AI_ADVISORY_POLL_INTERVAL_MS = 2_000;

/** Maximum automatic polling window from mount / poll start. */
export const AI_ADVISORY_POLL_MAX_MS = 45_000;

/** Public report GET path used for status refresh (read-only). */
export const AI_ADVISORY_STATUS_READ_PATH = "/api/v1/reports/";

/** Paths that must never be invoked by advisory refresh. */
export const AI_ADVISORY_FORBIDDEN_PATH_SNIPPETS = [
  "reenrich",
  "re-enrich",
  "ai-enrich",
  "/chat/completions",
  "deepseek",
  "/asp/v1/audit",
] as const;

export type AiAdvisoryStatus = PublicAiView["status"];

/**
 * Terminal for client polling: anything other than pending ends the loop.
 * not_requested / completed / failed / skipped are all terminal.
 */
export function isTerminalAiAdvisoryStatus(status: AiAdvisoryStatus | string): boolean {
  return status !== "pending";
}

export function shouldAutoPollAiAdvisory(args: {
  status: AiAdvisoryStatus | string;
  elapsedMs: number;
  maxMs?: number;
}): boolean {
  if (isTerminalAiAdvisoryStatus(args.status)) return false;
  const maxMs = args.maxMs ?? AI_ADVISORY_POLL_MAX_MS;
  return args.elapsedMs < maxMs;
}

export function hasAiAdvisoryPollWindowElapsed(
  elapsedMs: number,
  maxMs = AI_ADVISORY_POLL_MAX_MS,
): boolean {
  return elapsedMs >= maxMs;
}

/**
 * Pure scheduler helper: next delay after a tick.
 * Returns null when polling must stop (terminal or window elapsed).
 */
export function nextAiAdvisoryPollDelayMs(args: {
  status: AiAdvisoryStatus | string;
  elapsedMs: number;
  intervalMs?: number;
  maxMs?: number;
}): number | null {
  if (!shouldAutoPollAiAdvisory(args)) return null;
  return args.intervalMs ?? AI_ADVISORY_POLL_INTERVAL_MS;
}

/** Ensures a URL is a safe public report read (GET report by handle). */
export function isSafeAiAdvisoryReadUrl(url: string, publicHandle: string): boolean {
  try {
    const parsed = new URL(url, "http://localhost");
    const path = parsed.pathname;
    if (!path.includes(AI_ADVISORY_STATUS_READ_PATH)) return false;
    if (!path.includes(encodeURIComponent(publicHandle)) && !path.includes(publicHandle)) {
      return false;
    }
    const lower = url.toLowerCase();
    for (const snippet of AI_ADVISORY_FORBIDDEN_PATH_SNIPPETS) {
      if (lower.includes(snippet.toLowerCase())) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Extract only the public AI view from a full report payload.
 * Callers must not replace score/findings/report_json from this refresh.
 */
export function pickPublicAiView(report: { ai: PublicAiView }): PublicAiView {
  return report.ai;
}

/** Assert score/findings invariants were not mutated by a refresh merge. */
export function assertDeterministicFieldsUnchanged<
  T extends {
    score: unknown;
    findings: unknown;
    endpointOutcome: unknown;
  },
>(before: T, after: T): boolean {
  return (
    JSON.stringify(before.score) === JSON.stringify(after.score) &&
    JSON.stringify(before.findings) === JSON.stringify(after.findings) &&
    JSON.stringify(before.endpointOutcome) === JSON.stringify(after.endpointOutcome)
  );
}
