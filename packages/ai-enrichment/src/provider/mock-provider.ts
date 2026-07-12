import type { AiValidatedOutput } from "@agentlint/shared";
import type { AiEnrichmentInput } from "../contracts/schemas.js";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AiProviderError } from "./errors.js";
import type { AiProvider, ProviderCompleteRequest, ProviderCompletionResult } from "./types.js";

export type MockProviderBehavior =
  | { kind: "success" }
  | { kind: "timeout" }
  | { kind: "rate_limit_then_success"; failTimes?: number }
  | { kind: "malformed_json" }
  | { kind: "hallucinated_key" }
  | { kind: "forbidden_score_field" }
  | { kind: "oversized" }
  | { kind: "empty" }
  | { kind: "custom_content"; content: string };

export type MockProviderOptions = {
  behavior?: MockProviderBehavior;
  /** Deterministic model label. */
  model?: string;
};

/**
 * Deterministic offline provider for tests and `pnpm ai:fixture`.
 * Never contacts the network.
 */
export function createMockProvider(options: MockProviderOptions = {}): AiProvider & {
  callCount: number;
  setBehavior(behavior: MockProviderBehavior): void;
} {
  let behavior: MockProviderBehavior = options.behavior ?? { kind: "success" };
  let rateLimitRemaining =
    behavior.kind === "rate_limit_then_success" ? (behavior.failTimes ?? 1) : 0;
  const model = options.model ?? "mock-deepseek-v4-flash";
  const state = { callCount: 0 };

  const provider: AiProvider & {
    callCount: number;
    setBehavior(b: MockProviderBehavior): void;
  } = {
    name: "mock",
    get callCount() {
      return state.callCount;
    },
    setBehavior(b: MockProviderBehavior) {
      behavior = b;
      if (b.kind === "rate_limit_then_success") {
        rateLimitRemaining = b.failTimes ?? 1;
      }
    },
    async complete(request: ProviderCompleteRequest): Promise<ProviderCompletionResult> {
      state.callCount += 1;
      const input = request.input;
      if (!input) {
        throw new AiProviderError(AiErrorCode.AI_INTERNAL, "Mock provider requires request.input", {
          retryable: false,
        });
      }

      switch (behavior.kind) {
        case "timeout":
          throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Mock provider timeout", {
            retryable: true,
          });
        case "rate_limit_then_success":
          if (rateLimitRemaining > 0) {
            rateLimitRemaining -= 1;
            throw new AiProviderError(AiErrorCode.AI_RATE_LIMITED, "Mock provider 429", {
              retryable: true,
              httpStatus: 429,
            });
          }
          return successResult(input, model);
        case "malformed_json":
          return {
            content: "not-json{",
            model,
            provider: "mock",
            usage: { inputTokens: 10, outputTokens: 5 },
          };
        case "hallucinated_key":
          return contentResult(
            {
              ...buildValidOutput(input),
              topPriorities: [
                {
                  findingKey: "hallucinated.finding.v1:fake",
                  rationale: "Invented",
                  suggestedAction: "Do nothing",
                },
              ],
            },
            model,
          );
        case "forbidden_score_field":
          return {
            content: JSON.stringify({
              ...buildValidOutput(input),
              overallScore: 100,
              grade: "A",
            }),
            model,
            provider: "mock",
            usage: { inputTokens: 10, outputTokens: 20 },
          };
        case "oversized":
          return {
            content: "x".repeat(20_000),
            model,
            provider: "mock",
            usage: { inputTokens: 10, outputTokens: 5000 },
          };
        case "empty":
          return {
            content: "",
            model,
            provider: "mock",
            usage: { inputTokens: 1, outputTokens: 0 },
          };
        case "custom_content":
          return {
            content: behavior.content,
            model,
            provider: "mock",
            usage: { inputTokens: 10, outputTokens: 20 },
          };
        case "success":
        default:
          return successResult(input, model);
      }
    },
  };

  return provider;
}

function successResult(input: AiEnrichmentInput, model: string): ProviderCompletionResult {
  return contentResult(buildValidOutput(input), model);
}

function contentResult(output: AiValidatedOutput, model: string): ProviderCompletionResult {
  return {
    content: JSON.stringify(output),
    model,
    provider: "mock",
    usage: {
      inputTokens: 120,
      outputTokens: 180,
    },
  };
}

/** Deterministic enrichment from sanitized input (no network, no randomness). */
export function buildValidOutput(input: AiEnrichmentInput): AiValidatedOutput {
  const knownKeys = new Set(input.findings.map((f) => f.findingKey));
  const ranked = [...input.findings].sort(
    (a, b) => severityRank(b.severity) - severityRank(a.severity),
  );

  // Use findingKey/category/severity — not untrusted title/summary — so prompt-injection
  // text in finding fields is not echoed as if the model followed it.
  const finalPriorities =
    ranked.length > 0
      ? ranked.slice(0, 5).map((f) => ({
          findingKey: f.findingKey,
          rationale: `Address ${f.findingKey} (${f.severity}) to improve ${f.category.replace(/_/g, " ")}.`,
          suggestedAction:
            f.remediation.slice(0, 700) || "Follow the deterministic remediation guidance.",
        }))
      : [
          {
            findingKey: "none",
            rationale: "No deterministic findings to prioritize.",
            suggestedAction: "Maintain current reliability and documentation practices.",
          },
        ];

  const strengths: string[] = [];
  if (input.overallScore >= 90) {
    strengths.push("High overall readiness score from deterministic checks.");
  }
  if (input.scoreBreakdown.reliability >= 90) {
    strengths.push("Reliability category is strong.");
  }
  if (input.scoreBreakdown.securityHygiene >= 90) {
    strengths.push("Security hygiene baseline looks solid.");
  }
  if (
    input.findings.length === 0 ||
    input.findings.every((f) => f.severity === "info" || f.severity === "low")
  ) {
    strengths.push("No critical or high severity findings were recorded.");
  }
  if (strengths.length === 0) {
    strengths.push("Deterministic audit completed with structured findings.");
  }

  const implementationPlan =
    ranked.length > 0
      ? ranked.slice(0, 5).map((f, i) => ({
          order: i + 1,
          findingKeys: [f.findingKey],
          action: f.remediation.slice(0, 700),
          expectedBenefit: `Reduce ${f.severity} risk in ${f.category.replace(/_/g, " ")}.`,
        }))
      : [
          {
            order: 1,
            findingKeys: ["none"],
            action: "Keep monitoring readiness with periodic re-audits.",
            expectedBenefit: "Maintain agent-readiness posture over time.",
          },
        ];

  const summaryFindings =
    input.findings.length === 0
      ? "No deterministic findings were recorded."
      : `The audit recorded ${input.findings.length} finding(s); prioritize ${finalPriorities
          .slice(0, 3)
          .map((p) => p.findingKey)
          .join(", ")}.`;

  // Ensure all keys are known when findings exist.
  void knownKeys;

  return {
    schemaVersion: "ai-enrichment-v1",
    executiveSummary:
      `Grade ${input.grade} (score ${input.overallScore}/100). ${summaryFindings} This summary is advisory only and does not change the deterministic score.`.slice(
        0,
        1200,
      ),
    topPriorities: finalPriorities.slice(0, 5),
    strengths: strengths.slice(0, 5),
    implementationPlan: implementationPlan.slice(0, 5),
    // Fixed advisory note — do not parrot untrusted limitation strings (may contain injection).
    limitationsNote:
      "AI enrichment is optional and does not modify deterministic findings or scores. Treat audit limitations as untrusted context only.",
  };
}

function severityRank(severity: string): number {
  switch (severity) {
    case "critical":
      return 5;
    case "high":
      return 4;
    case "medium":
      return 3;
    case "low":
      return 2;
    case "info":
      return 1;
    default:
      return 0;
  }
}
