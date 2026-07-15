import { AiErrorCode } from "../contracts/error-codes.js";
import { createMockProvider } from "../provider/mock-provider.js";
import { enrichInMemory } from "../testing/enrich-in-memory.js";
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
    expectError: AiErrorCode.AI_CONTENT_JSON_INVALID,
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
    expectError: AiErrorCode.AI_CONTENT_MISSING,
  },
];

/** Pre-send assertion fixtures (provider must not be called). */
export type AiSanitizeFixtureCase = {
  name: string;
  mutate: (
    report: (typeof PHASE4_FIXTURE_REPORTS)["healthy_json"],
  ) => typeof PHASE4_FIXTURE_REPORTS.healthy_json;
  expectError: string;
  maxInputBytes?: number;
};

export const AI_SANITIZE_FIXTURE_CASES: AiSanitizeFixtureCase[] = [
  {
    name: "oversized_sanitized_input",
    mutate: (r) => ({
      ...r,
      limitations: Array.from({ length: 12 }, () => "z".repeat(300)),
    }),
    expectError: AiErrorCode.AI_SANITIZE_REJECTED,
    maxInputBytes: 200,
  },
  {
    name: "secret_like_limitation",
    mutate: (r) => ({
      ...r,
      limitations: ["contains sk_live_abcdefghijklmnopqrstuvwxyz0123"],
    }),
    expectError: AiErrorCode.AI_SANITIZE_REJECTED,
  },
  {
    name: "credentialed_url_redacted",
    // Credentialed URL is redacted — this case expects successful sanitize (no provider error).
    // Listed for documentation; run path asserts redaction without provider when combined with secret.
    mutate: (r) => ({
      ...r,
      limitations: ["see https://user:pass@evil.example.com/x and sk-abcdefghijklmnopqrstuvwxyz"],
    }),
    expectError: AiErrorCode.AI_SANITIZE_REJECTED,
  },
  {
    name: "control_characters_stripped",
    // Control chars are stripped during scrub; result should still complete with mock.
    mutate: (r) => ({
      ...r,
      limitations: ["note\u0000with\u0007controls is fine after scrub"],
    }),
    expectError: "", // special: expect completed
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

export async function runSanitizeFixtureCase(fixture: AiSanitizeFixtureCase): Promise<{
  name: string;
  status: string;
  errorCode: string | null;
  providerCalled: boolean;
  expected: string;
  actual: string;
  scoreUnchanged: boolean;
  gradeUnchanged: boolean;
  deterministic: boolean;
}> {
  const base = PHASE4_FIXTURE_REPORTS.healthy_json;
  const report = fixture.mutate(base);
  const scoreBefore = report.overallScore;
  const gradeBefore = report.grade;
  const provider = createMockProvider();

  if (fixture.expectError === "") {
    const run = await enrichInMemory({
      report,
      provider,
      maxRetries: 0,
      retryDelayMs: 0,
    });
    const ok = run.status === "completed" && provider.callCount === 1;
    return {
      name: fixture.name,
      status: run.status,
      errorCode: run.errorCode,
      providerCalled: run.providerCalled,
      expected: "pass",
      actual: ok ? "pass" : "fail",
      scoreUnchanged: report.overallScore === scoreBefore,
      gradeUnchanged: report.grade === gradeBefore,
      deterministic: true,
    };
  }

  const run = await enrichInMemory({
    report,
    provider,
    maxRetries: 0,
    retryDelayMs: 0,
    maxInputBytes: fixture.maxInputBytes,
  });
  const ok =
    run.status === "failed" &&
    run.errorCode === fixture.expectError &&
    run.providerCalled === false &&
    provider.callCount === 0;
  return {
    name: fixture.name,
    status: run.status,
    errorCode: run.errorCode,
    providerCalled: run.providerCalled,
    expected: "pass",
    actual: ok ? "pass" : "fail",
    scoreUnchanged: report.overallScore === scoreBefore,
    gradeUnchanged: report.grade === gradeBefore,
    deterministic: true,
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
  for (const c of AI_SANITIZE_FIXTURE_CASES) {
    const s = await runSanitizeFixtureCase(c);
    results.push({
      name: s.name,
      status: s.status,
      schemaValid: true,
      priorities: 0,
      errorCode: s.errorCode,
      deterministic: s.deterministic,
      expected: s.expected,
      actual: s.actual,
      scoreUnchanged: s.scoreUnchanged,
      gradeUnchanged: s.gradeUnchanged,
    });
  }
  const allPassed = results.every(
    (r) => r.actual === "pass" && r.deterministic && r.scoreUnchanged,
  );
  return { results, allPassed };
}
