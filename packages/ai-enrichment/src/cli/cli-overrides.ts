import { AI_LIMITS } from "../contracts/limits.js";
import type { AiEnrichmentConfig } from "../service/config.js";

export type CliReenrichArgs = {
  auditId: string | null;
  force: boolean;
  mock: boolean;
  timeoutMs: number | null;
  totalDeadlineMs: number | null;
  maxRetries: number | null;
  maxOutputTokens: number | null;
};

function parseNonNegInt(raw: string | undefined, label: string, max: number): number {
  if (raw == null || raw === "") {
    throw new Error(`${label} requires a value`);
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > max) {
    throw new Error(`${label} must be an integer 0..${max}`);
  }
  return n;
}

function parsePositiveInt(raw: string | undefined, label: string, max: number): number {
  const n = parseNonNegInt(raw, label, max);
  if (n <= 0) throw new Error(`${label} must be > 0`);
  return n;
}

export function parseCliReenrichArgs(argv: string[]): CliReenrichArgs {
  let auditId: string | null = null;
  let force = false;
  let mock = false;
  let timeoutMs: number | null = null;
  let totalDeadlineMs: number | null = null;
  let maxRetries: number | null = null;
  let maxOutputTokens: number | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--audit-id" || a === "--auditId") {
      auditId = argv[i + 1] ?? null;
      i += 1;
    } else if (a === "--force") {
      force = true;
    } else if (a === "--mock") {
      mock = true;
    } else if (a === "--timeout-ms") {
      timeoutMs = parsePositiveInt(argv[i + 1], "--timeout-ms", AI_LIMITS.maxTimeoutMs);
      i += 1;
    } else if (a === "--total-deadline-ms") {
      totalDeadlineMs = parsePositiveInt(
        argv[i + 1],
        "--total-deadline-ms",
        AI_LIMITS.maxTotalDeadlineMs,
      );
      i += 1;
    } else if (a === "--max-retries") {
      maxRetries = parseNonNegInt(argv[i + 1], "--max-retries", 2);
      i += 1;
    } else if (a === "--max-output-tokens") {
      maxOutputTokens = parsePositiveInt(argv[i + 1], "--max-output-tokens", 8000);
      i += 1;
    }
  }
  return { auditId, force, mock, timeoutMs, totalDeadlineMs, maxRetries, maxOutputTokens };
}

export function applyCliOverrides(
  base: AiEnrichmentConfig,
  overrides: {
    timeoutMs: number | null;
    totalDeadlineMs: number | null;
    maxRetries: number | null;
    maxOutputTokens: number | null;
  },
): { config: AiEnrichmentConfig; appliedOverrides: Record<string, number> } {
  const appliedOverrides: Record<string, number> = {};
  const config = { ...base };
  if (overrides.timeoutMs != null) {
    config.timeoutMs = overrides.timeoutMs;
    appliedOverrides.timeoutMs = overrides.timeoutMs;
  }
  if (overrides.totalDeadlineMs != null) {
    config.totalDeadlineMs = overrides.totalDeadlineMs;
    appliedOverrides.totalDeadlineMs = overrides.totalDeadlineMs;
  }
  if (overrides.maxRetries != null) {
    config.maxRetries = overrides.maxRetries;
    appliedOverrides.maxRetries = overrides.maxRetries;
  }
  if (overrides.maxOutputTokens != null) {
    config.maxOutputTokens = overrides.maxOutputTokens;
    appliedOverrides.maxOutputTokens = overrides.maxOutputTokens;
  }
  if (config.totalDeadlineMs < config.timeoutMs) {
    throw new Error("total deadline must be >= per-attempt timeout");
  }
  return { config, appliedOverrides };
}
