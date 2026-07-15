import type { AiValidatedOutput } from "@agentlint/shared";
import { aiValidatedOutputSchema } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AI_LIMITS } from "../contracts/limits.js";
import { AiProviderError } from "../provider/errors.js";
import { isLikelyTruncatedFinishReason, parseProviderJson } from "../provider/response-parser.js";
import type { SafeProviderShapeDiagnostics } from "../provider/safe-diagnostics.js";

const FORBIDDEN_TOP_LEVEL = new Set([
  "overallScore",
  "grade",
  "categoryScore",
  "categoryScores",
  "penalty",
  "penalties",
  "severity",
  "confidence",
  "score",
  "scoreBreakdown",
  "findings",
  "evidence",
  "rawEvidence",
  "readinessVerdict",
  "endpointOutcome",
  "initialHttpStatus",
  "finalHttpStatus",
  "scoreLabel",
  "outcomeReasonCode",
]);

export type ValidateEnrichmentOptions = {
  /** Optional safe diagnostics from the provider adapter (no raw body). */
  diagnostics?: Partial<SafeProviderShapeDiagnostics> | null;
  finishReason?: string | null;
};

/**
 * Strict parse + domain validation against known deterministic finding keys.
 * Content extraction is practical (fence / whitespace); schema remains strict.
 */
export function validateEnrichmentOutput(
  rawContent: string,
  knownFindingKeys: ReadonlySet<string>,
  options: ValidateEnrichmentOptions = {},
): AiValidatedOutput {
  if (isLikelyTruncatedFinishReason(options.finishReason)) {
    // Still attempt parse — complete JSON with finish_reason=length is rare but valid.
    // If parse fails as truncated, response-parser raises AI_CONTENT_TRUNCATED (retryable).
  }

  let json: unknown;
  try {
    json = parseProviderJson(
      rawContent,
      AI_LIMITS.maxOutputBytes,
      options.diagnostics ?? undefined,
    );
  } catch (error) {
    if (
      error instanceof AiProviderError &&
      error.code === AiErrorCode.AI_CONTENT_JSON_INVALID &&
      isLikelyTruncatedFinishReason(options.finishReason)
    ) {
      throw new AiProviderError(
        AiErrorCode.AI_CONTENT_TRUNCATED,
        "Provider content incomplete (finish_reason indicates length limit)",
        {
          retryable: true,
          diagnostics: error.diagnostics,
        },
      );
    }
    throw error;
  }

  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new AiProviderError(AiErrorCode.AI_SCHEMA_INVALID, "Output root must be an object", {
      retryable: false,
    });
  }

  const obj = json as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_TOP_LEVEL.has(key)) {
      throw new AiProviderError(
        AiErrorCode.AI_FORBIDDEN_FIELD,
        `Forbidden field in AI output: ${key}`,
        { retryable: false },
      );
    }
  }

  const parsed = aiValidatedOutputSchema.safeParse(json);
  if (!parsed.success) {
    throw new AiProviderError(AiErrorCode.AI_SCHEMA_INVALID, "AI output failed schema validation", {
      retryable: false,
    });
  }

  const output = parsed.data;
  assertFindingKeysKnown(output, knownFindingKeys);
  assertPlanOrder(output);
  return output;
}

function assertFindingKeysKnown(
  output: AiValidatedOutput,
  knownFindingKeys: ReadonlySet<string>,
): void {
  // When the audit has zero findings, priorities must not invent keys.
  if (knownFindingKeys.size === 0) {
    for (const p of output.topPriorities) {
      if (p.findingKey !== "none") {
        throw new AiProviderError(
          AiErrorCode.AI_UNKNOWN_FINDING_KEY,
          "Unknown findingKey with empty findings set",
          { retryable: false },
        );
      }
    }
    for (const step of output.implementationPlan) {
      for (const k of step.findingKeys) {
        if (k !== "none") {
          throw new AiProviderError(
            AiErrorCode.AI_UNKNOWN_FINDING_KEY,
            "Unknown findingKey in plan with empty findings set",
            { retryable: false },
          );
        }
      }
    }
    return;
  }

  for (const p of output.topPriorities) {
    if (!knownFindingKeys.has(p.findingKey)) {
      throw new AiProviderError(
        AiErrorCode.AI_UNKNOWN_FINDING_KEY,
        "AI output references unknown findingKey",
        { retryable: false },
      );
    }
  }
  for (const step of output.implementationPlan) {
    for (const k of step.findingKeys) {
      if (!knownFindingKeys.has(k)) {
        throw new AiProviderError(
          AiErrorCode.AI_UNKNOWN_FINDING_KEY,
          "AI plan references unknown findingKey",
          { retryable: false },
        );
      }
    }
  }
}

function assertPlanOrder(output: AiValidatedOutput): void {
  const orders = output.implementationPlan.map((s) => s.order);
  // Reject duplicates explicitly (sorted contiguous check alone is ambiguous for [1,1,2]).
  if (new Set(orders).size !== orders.length) {
    throw new AiProviderError(
      AiErrorCode.AI_SCHEMA_INVALID,
      "implementationPlan order must be unique",
      { retryable: false },
    );
  }
  const sorted = [...orders].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i] !== i + 1) {
      throw new AiProviderError(
        AiErrorCode.AI_SCHEMA_INVALID,
        "implementationPlan order must be contiguous starting at 1",
        { retryable: false },
      );
    }
  }
}
