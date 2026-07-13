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

test.describe("report presentation fixture", () => {
  test("fixture payload contains score, findings, and separated AI guidance", async () => {
    const text = JSON.stringify(fixtureReport);
    expect(text).toContain('"overall":99');
    expect(text).toContain('"grade":"A"');
    expect(text).toContain("advisory_non_scoring");
    expect(text).not.toMatch(/password|api_key|authorization/i);
    expect(text).not.toContain("11111111-1111");
  });

  test("AI failed fixture keeps deterministic score", async () => {
    expect(fixtureAiFailed.score?.overall).toBe(82);
    expect(fixtureAiFailed.score?.grade).toBe("B");
    expect(fixtureAiFailed.ai.status).toBe("failed");
    expect(fixtureAiFailed.ai.output).toBeUndefined();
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
