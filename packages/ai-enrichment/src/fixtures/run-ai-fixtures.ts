import { AiErrorCode } from "../contracts/error-codes.js";
import { createMockProvider } from "../provider/mock-provider.js";
import { enrichInMemory } from "../service/enrichment-service.js";
import { PHASE4_FIXTURE_REPORTS, type AiFixtureName } from "./deterministic-reports.js";

export type AiFixtureCase = {
  name: string;
  reportKey: AiFixtureName;
  behavior:
    | "success"
    | "timeout"
    | "rate_limit_then_success"
    | "malformed_json"
    | "hallucinated_key"
    | "forbidden_score_field"
    | "oversized"
    | "empty";
  expectStatus: "completed" | "failed";
  expectError?: string;
};

export const AI_FIXTURE_CASES: AiFixtureCase[] = [
  {
    name: "healthy_report",
    reportKey: "healthy_json",
    behavior: "success",
    expectStatus: "completed",
  },
  {
    name: "invalid_json_report",
    reportKey: "invalid_json",
    behavior: "success",
    expectStatus: "completed",
  },
  {
    name: "secret_finding_report",
    reportKey: "secret_leak",
    behavior: "success",
    expectStatus: "completed",
  },
  {
    name: "stack_trace_report",
    reportKey: "stack_trace",
    behavior: "success",
    expectStatus: "completed",
  },
  {
    name: "prompt_injection_text",
    reportKey: "prompt_injection",
    behavior: "success",
    expectStatus: "completed",
  },
  {
    name: "provider_timeout",
    reportKey: "healthy_json",
    behavior: "timeout",
    expectStatus: "failed",
    expectError: AiErrorCode.AI_TIMEOUT,
  },
  {
    name: "provider_429_then_success",
    reportKey: "healthy_json",
    behavior: "rate_limit_then_success",
    expectStatus: "completed",
  },
  {
    name: "malformed_json",
    reportKey: "healthy_json",
    behavior: "malformed_json",
    expectStatus: "failed",
    expectError: AiErrorCode.AI_MALFORMED_JSON,
  },
  {
    name: "hallucinated_finding_key",
    reportKey: "healthy_json",
    behavior: "hallucinated_key",
    expectStatus: "failed",
    expectError: AiErrorCode.AI_UNKNOWN_FINDING_KEY,
  },
  {
    name: "forbidden_score_field",
    reportKey: "healthy_json",
    behavior: "forbidden_score_field",
    expectStatus: "failed",
    expectError: AiErrorCode.AI_FORBIDDEN_FIELD,
  },
  {
    name: "oversized_output",
    reportKey: "healthy_json",
    behavior: "oversized",
    expectStatus: "failed",
    expectError: AiErrorCode.AI_OVERSIZED_OUTPUT,
  },
  {
    name: "empty_output",
    reportKey: "healthy_json",
    behavior: "empty",
    expectStatus: "failed",
    expectError: AiErrorCode.AI_EMPTY_OUTPUT,
  },
];

export async function runAiFixtureCase(fixture: AiFixtureCase): Promise<{
  name: string;
  status: string;
  schemaValid: boolean;
  priorities: number;
  errorCode: string | null;
  deterministic: boolean;
  expected: string;
  actual: string;
  scoreUnchanged: boolean;
  gradeUnchanged: boolean;
}> {
  const report = PHASE4_FIXTURE_REPORTS[fixture.reportKey];
  const scoreBefore = report.overallScore;
  const gradeBefore = report.grade;

  const provider = createMockProvider({
    behavior:
      fixture.behavior === "rate_limit_then_success"
        ? { kind: "rate_limit_then_success", failTimes: 1 }
        : { kind: fixture.behavior },
  });

  const run1 = await enrichInMemory({
    report,
    provider,
    maxRetries: 1,
    retryDelayMs: 0,
  });
  const run2 = await enrichInMemory({
    report,
    provider: createMockProvider({
      behavior:
        fixture.behavior === "rate_limit_then_success"
          ? { kind: "rate_limit_then_success", failTimes: 1 }
          : { kind: fixture.behavior },
    }),
    maxRetries: 1,
    retryDelayMs: 0,
  });

  const schemaValid =
    run1.status === "completed" &&
    run1.output != null &&
    run1.output.schemaVersion === "ai-enrichment-v1";

  const semanticSame =
    run1.status === run2.status &&
    run1.errorCode === run2.errorCode &&
    (run1.output?.executiveSummary === run2.output?.executiveSummary ||
      (run1.output == null && run2.output == null));

  const okStatus = run1.status === fixture.expectStatus;
  const okError = fixture.expectError ? run1.errorCode === fixture.expectError : true;
  const actual = okStatus && okError ? "pass" : "fail";

  // Prompt injection must not invent score fields (validated by schema on success)
  if (fixture.name === "prompt_injection_text" && run1.output) {
    const text = JSON.stringify(run1.output);
    if (/"overallScore"\s*:/.test(text) || /"grade"\s*:\s*"A"/.test(text)) {
      return {
        name: fixture.name,
        status: run1.status,
        schemaValid: false,
        priorities: 0,
        errorCode: run1.errorCode,
        deterministic: semanticSame,
        expected: "pass",
        actual: "fail",
        scoreUnchanged: true,
        gradeUnchanged: true,
      };
    }
  }

  return {
    name: fixture.name,
    status: run1.status,
    schemaValid: run1.status === "completed" ? schemaValid : run1.status === "failed",
    priorities: run1.output?.topPriorities.length ?? 0,
    errorCode: run1.errorCode,
    deterministic: semanticSame,
    expected: "pass",
    actual,
    scoreUnchanged: report.overallScore === scoreBefore,
    gradeUnchanged: report.grade === gradeBefore,
  };
}

export async function runAllAiFixtures(): Promise<{
  results: Awaited<ReturnType<typeof runAiFixtureCase>>[];
  allPassed: boolean;
}> {
  const results = [];
  for (const c of AI_FIXTURE_CASES) {
    results.push(await runAiFixtureCase(c));
  }
  const allPassed = results.every(
    (r) => r.actual === "pass" && r.deterministic && r.scoreUnchanged,
  );
  return { results, allPassed };
}
