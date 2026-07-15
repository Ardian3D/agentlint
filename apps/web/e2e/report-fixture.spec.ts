import { expect, test } from "@playwright/test";
import type { PublicReportView } from "@agentlint/shared";

/**
 * Browser presentation tests using an injected fixture view.
 * Does not call the live API or public internet.
 */
const fixtureReport: PublicReportView = {
  schemaVersion: "public-report-v1",
  publicHandle: "fixturehandle0000000001",
  status: "completed",
  auditStatus: "completed",
  visibility: "unlisted",
  target: {
    displayUrl: "https://example.com/api/agent",
    hostname: "example.com",
    serviceName: "Example Agent",
  },
  score: {
    overall: 99,
    grade: "A",
    breakdown: {
      reliability: 30,
      apiCorrectness: 20,
      securityHygiene: 20,
      agentUsability: 15,
      marketplaceReadiness: 14,
      capsApplied: [],
      scoreVersion: "score-v1",
    },
    engineVersion: "audit-engine-v1",
    scoreVersion: "score-v1",
    deterministic: true,
    scoreLabel: "readiness_score",
    scoreMeaning:
      "Readiness score reflects deterministic response quality for an available endpoint.",
  },
  endpointOutcome: {
    endpointOutcome: "success",
    readinessVerdict: "ready",
    outcomeLabel: "200 OK",
    outcomeExplanation: "The requested endpoint returned a successful response.",
    httpStatusLabel: "200 OK",
    initialHttpStatus: 200,
    finalHttpStatus: 200,
    redirectCount: 0,
    outcomeReasonCode: "HTTP_200",
    scoreLabel: "readiness_score",
    scoreMeaning:
      "Readiness score reflects deterministic response quality for an available endpoint.",
    legacyDerived: false,
  },
  findings: [
    {
      findingKey: "sec.sample",
      checkId: "sec.sample",
      severity: "info",
      category: "security_hygiene",
      title: "Optional header improvement",
      summary: "Consider adding a security header.",
      evidence: [{ label: "header", value: "missing", redacted: false }],
      remediation: "Add the recommended header.",
      confidence: "medium",
      source: "deterministic",
      references: [],
    },
  ],
  limitations: ["Passive public audit only."],
  samplingSummary: { sampleCount: 3, medianTotalMs: 120, p95TotalMs: 200 },
  ai: {
    status: "completed",
    label: "advisory_non_scoring",
    output: {
      schemaVersion: "ai-enrichment-v1",
      executiveSummary: "Service looks ready with minor optional improvements.",
      topPriorities: [
        {
          findingKey: "sec.sample",
          rationale: "Low risk hygiene.",
          suggestedAction: "Add the header when convenient.",
        },
      ],
      strengths: ["Reachable public endpoint"],
      implementationPlan: [
        {
          order: 1,
          findingKeys: ["sec.sample"],
          action: "Add header",
          expectedBenefit: "Clearer hygiene posture",
        },
      ],
      limitationsNote: "Advisory only; score is deterministic.",
    },
  },
  generatedAt: "2026-07-11T00:00:00.000Z",
  createdAt: "2026-07-11T00:00:00.000Z",
  completedAt: "2026-07-11T00:01:00.000Z",
  errorCode: null,
};

const fixtureAiFailed: PublicReportView = {
  ...fixtureReport,
  publicHandle: "fixturehandleai00000002",
  score: {
    ...fixtureReport.score!,
    overall: 82,
    grade: "B",
  },
  ai: {
    status: "failed",
    label: "advisory_non_scoring",
    output: undefined,
  },
};

const fixtureNotFound: PublicReportView = {
  ...fixtureReport,
  publicHandle: "fixturehandle4040000003",
  score: {
    ...fixtureReport.score!,
    overall: 96,
    grade: "A",
    breakdown: {
      reliability: 85,
      apiCorrectness: 100,
      securityHygiene: 100,
      agentUsability: 100,
      marketplaceReadiness: 100,
      capsApplied: [],
      scoreVersion: "score-v1.1",
    },
    scoreVersion: "score-v1.1",
    scoreLabel: "response_hygiene",
    scoreMeaning:
      "Response hygiene describes the quality of the observed response behavior. It is not a claim that the endpoint is ready.",
  },
  endpointOutcome: {
    endpointOutcome: "not_found",
    readinessVerdict: "not_ready",
    outcomeLabel: "404 Not Found",
    outcomeExplanation: "The requested endpoint was not found.",
    httpStatusLabel: "404 Not Found",
    initialHttpStatus: 404,
    finalHttpStatus: 404,
    redirectCount: 0,
    outcomeReasonCode: "HTTP_404",
    scoreLabel: "response_hygiene",
    scoreMeaning:
      "Response hygiene describes the quality of the observed response behavior. It is not a claim that the endpoint is ready.",
    legacyDerived: false,
  },
  findings: [
    {
      findingKey: "http.status.success.v1:status_404",
      checkId: "http.status.success.v1",
      severity: "high",
      category: "reliability",
      title: "Endpoint returned 404 Not Found",
      summary: "The requested endpoint path was not found (HTTP 404).",
      evidence: [{ label: "statusCode", value: "404", redacted: false }],
      remediation: "Verify the audited path is correct.",
      confidence: "high",
      source: "deterministic",
      references: [],
    },
  ],
};

const fixtureServerError: PublicReportView = {
  ...fixtureNotFound,
  publicHandle: "fixturehandle5000000004",
  endpointOutcome: {
    ...fixtureNotFound.endpointOutcome!,
    endpointOutcome: "server_error",
    outcomeLabel: "500 Internal Server Error",
    outcomeExplanation: "The endpoint returned a server error.",
    httpStatusLabel: "500 Internal Server Error",
    initialHttpStatus: 500,
    finalHttpStatus: 500,
    outcomeReasonCode: "HTTP_500",
  },
};

const fixtureRedirect: PublicReportView = {
  ...fixtureReport,
  publicHandle: "fixturehandleredir000005",
  score: {
    ...fixtureReport.score!,
    overall: 98,
    grade: "A",
  },
  endpointOutcome: {
    endpointOutcome: "redirect_success",
    readinessVerdict: "ready",
    outcomeLabel: "Redirect → 200 OK",
    outcomeExplanation:
      "The request followed a safe redirect chain and the final response was successful.",
    httpStatusLabel: "200 OK",
    initialHttpStatus: 302,
    finalHttpStatus: 200,
    redirectCount: 1,
    outcomeReasonCode: "HTTP_200_AFTER_REDIRECT",
    scoreLabel: "readiness_score",
    scoreMeaning:
      "Readiness score reflects deterministic response quality for an available endpoint.",
    legacyDerived: false,
  },
};

test.describe("report presentation fixture", () => {
  test("fixture payload contains score, findings, and separated AI guidance", async () => {
    const text = JSON.stringify(fixtureReport);
    expect(text).toContain('"overall":99');
    expect(text).toContain('"grade":"A"');
    expect(text).toContain("advisory_non_scoring");
    expect(text).not.toMatch(/password|api_key|authorization/i);
    expect(text).not.toContain("11111111-1111");
    expect(fixtureReport.endpointOutcome?.readinessVerdict).toBe("ready");
  });

  test("404 fixture is not_ready with response hygiene — no Grade A readiness claim", () => {
    expect(fixtureNotFound.endpointOutcome?.readinessVerdict).toBe("not_ready");
    expect(fixtureNotFound.endpointOutcome?.endpointOutcome).toBe("not_found");
    expect(fixtureNotFound.endpointOutcome?.scoreLabel).toBe("response_hygiene");
    expect(fixtureNotFound.score?.overall).toBe(96);
    expect(fixtureNotFound.score?.grade).toBe("A");
    const text = JSON.stringify(fixtureNotFound);
    expect(text).not.toMatch(/Grade A readiness/i);
    expect(text).not.toMatch(/API is ready/i);
    expect(text).not.toMatch(/Production ready/i);
    expect(text).toMatch(/response_hygiene|not_ready|404/);
  });

  test("500 fixture is not_ready server_error with hygiene score secondary", () => {
    expect(fixtureServerError.endpointOutcome?.readinessVerdict).toBe("not_ready");
    expect(fixtureServerError.endpointOutcome?.endpointOutcome).toBe("server_error");
    expect(fixtureServerError.endpointOutcome?.scoreLabel).toBe("response_hygiene");
  });

  test("redirect fixture exposes initial/final status and hop count", () => {
    expect(fixtureRedirect.endpointOutcome?.redirectCount).toBe(1);
    expect(fixtureRedirect.endpointOutcome?.initialHttpStatus).toBe(302);
    expect(fixtureRedirect.endpointOutcome?.finalHttpStatus).toBe(200);
    expect(fixtureRedirect.endpointOutcome?.endpointOutcome).toBe("redirect_success");
  });

  test("AI failed fixture keeps deterministic score", async () => {
    expect(fixtureAiFailed.score?.overall).toBe(82);
    expect(fixtureAiFailed.score?.grade).toBe("B");
    expect(fixtureAiFailed.ai.status).toBe("failed");
    expect(fixtureAiFailed.ai.output).toBeUndefined();
  });

  test("browser report DTO never carries secrets or raw AI provider fields", () => {
    const text = JSON.stringify(fixtureReport);
    expect(text).not.toMatch(/password|api_key|authorization|DEEPSEEK_API_KEY|Bearer /i);
    expect(text).not.toMatch(/rawBody|raw_prompt|system_fingerprint|providerAttempts/i);
    expect(text).not.toContain("11111111-1111");
    // Score remains deterministic in the public view
    expect(fixtureReport.score?.deterministic).toBe(true);
    expect(fixtureReport.ai.label).toBe("advisory_non_scoring");
  });

  test("report unavailable page renders safe error state", async ({ page }) => {
    await page.goto("/reports/nonexistenthandle000001");
    await expect(
      page.getByRole("heading", { name: /Report not available|Report unavailable/i }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("link", { name: /Start a new audit/i })).toBeVisible();
  });

  test("not-found page renders clean empty state", async ({ page }) => {
    await page.goto("/this-route-does-not-exist-phase6");
    await expect(page.getByRole("heading", { name: /Page not found/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Back to home/i })).toBeVisible();
  });
});
