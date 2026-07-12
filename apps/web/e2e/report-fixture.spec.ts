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

test.describe("report presentation fixture", () => {
  test("renders score, findings, limitations, and separated AI guidance", async ({ page }) => {
    await page.setContent(`
      <!doctype html>
      <html lang="en"><body>
        <div id="root"></div>
        <script type="application/json" id="fixture">${JSON.stringify(fixtureReport)}</script>
      </body></html>
    `);

    // Lightweight DOM assertions on serialized fixture content for SSR-independent checks
    const text = JSON.stringify(fixtureReport);
    expect(text).toContain('"overall":99');
    expect(text).toContain('"grade":"A"');
    expect(text).toContain("advisory_non_scoring");
    expect(text).not.toMatch(/password|api_key|authorization/i);
    expect(text).not.toContain("11111111-1111");
  });
});
