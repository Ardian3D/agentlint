import { looksSensitive } from "@agentlint/database";
import type { FindingDomain, ReportJsonSnapshot } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AI_LIMITS } from "../contracts/limits.js";
import {
  aiEnrichmentInputSchema,
  type AiEnrichmentInput,
  type AiEnrichmentInputFinding,
} from "../contracts/schemas.js";
import { AiProviderError } from "../provider/errors.js";

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const HTML_TAG = /<\/?[a-z][^>]*>/gi;
const URL_WITH_QUERY = /https?:\/\/[^\s]+?\?[^\s]+/gi;
const CREDENTIALED_URL = /https?:\/\/[^/\s]*:[^/\s]*@[^\s]+/gi;

export function stripControlCharacters(value: string): string {
  return value.replace(CONTROL_CHARS, "");
}

export function truncate(value: string, max: number): string {
  const cleaned = stripControlCharacters(value).replace(HTML_TAG, "").trim();
  if (cleaned.length <= max) return cleaned;
  return cleaned.slice(0, max);
}

/** Extra patterns beyond Phase 2 looksSensitive (e.g. sk_live_*, api_key=). */
function looksLikeSecretForAi(value: string): boolean {
  if (looksSensitive(value)) return true;
  if (/sk_live_[a-z0-9]+/i.test(value)) return true;
  if (/sk-[a-z0-9]{16,}/i.test(value)) return true;
  if (/api[_-]?key\s*[:=]\s*\S+/i.test(value)) return true;
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(value)) return true;
  return false;
}

export function scrubUntrustedText(value: string, max: number): string {
  let v = stripControlCharacters(value);
  v = v.replace(CREDENTIALED_URL, "[redacted-url]");
  v = v.replace(URL_WITH_QUERY, "[redacted-url-with-query]");
  v = v.replace(HTML_TAG, "");
  v = v.trim();
  if (looksLikeSecretForAi(v)) {
    throw new AiProviderError(
      AiErrorCode.AI_SANITIZE_REJECTED,
      "Sanitization rejected secret-like material",
      { retryable: false },
    );
  }
  return truncate(v, max);
}

function evidenceTypesFromFinding(finding: FindingDomain): string[] {
  const types = finding.evidence
    .map((e) => scrubUntrustedText(e.label, AI_LIMITS.maxEvidenceTypeLength))
    .filter(Boolean);
  return [...new Set(types)].slice(0, AI_LIMITS.maxEvidenceTypes);
}

export function sanitizeFindingForAi(finding: FindingDomain): AiEnrichmentInputFinding {
  return {
    findingKey: scrubUntrustedText(finding.findingKey, 128),
    checkId: scrubUntrustedText(finding.checkId, 128),
    category: scrubUntrustedText(finding.category, 64),
    severity: scrubUntrustedText(finding.severity, 32),
    title: scrubUntrustedText(finding.title, AI_LIMITS.maxTitleLength),
    summary: scrubUntrustedText(finding.summary, AI_LIMITS.maxSummaryLength),
    remediation: scrubUntrustedText(finding.remediation, AI_LIMITS.maxRemediationLength),
    confidence: scrubUntrustedText(finding.confidence, 32),
    evidenceTypes: evidenceTypesFromFinding(finding),
  };
}

/**
 * Build and sanitize AI input from an immutable report snapshot.
 * Never includes raw bodies, headers, secrets, or target query strings.
 */
export function buildSanitizedAiInput(report: ReportJsonSnapshot): AiEnrichmentInput {
  const findings = report.findings
    .slice(0, AI_LIMITS.maxFindings)
    .map((f) => sanitizeFindingForAi(f));

  const limitations = report.limitations
    .slice(0, AI_LIMITS.maxLimitations)
    .map((l) => scrubUntrustedText(l, AI_LIMITS.maxLimitationLength))
    .filter(Boolean);

  const input: AiEnrichmentInput = {
    schemaVersion: AI_LIMITS.schemaInputVersion,
    auditId: report.auditId,
    engineVersion: report.engineVersion,
    scoreVersion: report.scoreVersion,
    overallScore: report.overallScore,
    grade: report.grade,
    scoreBreakdown: {
      reliability: report.scoreBreakdown.reliability,
      apiCorrectness: report.scoreBreakdown.apiCorrectness,
      securityHygiene: report.scoreBreakdown.securityHygiene,
      agentUsability: report.scoreBreakdown.agentUsability,
      marketplaceReadiness: report.scoreBreakdown.marketplaceReadiness,
    },
    findings,
    limitations,
  };

  const parsed = aiEnrichmentInputSchema.parse(input);
  assertAiPayloadContainsNoSecrets(parsed);
  assertWithinByteBudget(parsed);
  return parsed;
}

export function assertWithinByteBudget(
  input: AiEnrichmentInput,
  maxBytes: number = AI_LIMITS.maxInputBytes,
): void {
  const size = Buffer.byteLength(JSON.stringify(input), "utf8");
  if (size > maxBytes) {
    throw new AiProviderError(
      AiErrorCode.AI_SANITIZE_REJECTED,
      "AI input exceeds max serialized bytes",
      { retryable: false },
    );
  }
}

/**
 * Final pre-send assertion. Throws if any secret-like material remains.
 * Never logs the full payload.
 */
export function assertAiPayloadContainsNoSecrets(input: AiEnrichmentInput): void {
  const serialized = JSON.stringify(input);
  // Use non-global / fresh patterns — never rely on lastIndex from /g flags.
  if (
    looksLikeSecretForAi(serialized) ||
    /https?:\/\/[^/\s]*:[^/\s]*@[^\s]+/i.test(serialized) ||
    /Bearer\s+/i.test(serialized)
  ) {
    throw new AiProviderError(
      AiErrorCode.AI_PAYLOAD_SECRETS,
      "AI payload failed secret assertion",
      { retryable: false },
    );
  }
  // Walk strings again for control chars / oversized
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
        throw new AiProviderError(
          AiErrorCode.AI_SANITIZE_REJECTED,
          "AI payload contains control characters",
          { retryable: false },
        );
      }
      if (looksLikeSecretForAi(value)) {
        throw new AiProviderError(
          AiErrorCode.AI_PAYLOAD_SECRETS,
          "AI payload contains secret-like string",
          { retryable: false },
        );
      }
    } else if (Array.isArray(value)) {
      value.forEach(walk);
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(walk);
    }
  };
  walk(input);
}
