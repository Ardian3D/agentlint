import { describe, expect, it } from "vitest";
import { AiErrorCode } from "../contracts/error-codes.js";
import { createMockProvider } from "../provider/mock-provider.js";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";
import { enrichInMemory } from "../testing/enrich-in-memory.js";
import { runAllAiFixtures } from "../fixtures/run-ai-fixtures.js";
import { loadAiEnrichmentConfig } from "./config.js";

describe("enrichInMemory", () => {
  it("completes with mock success without network", async () => {
    const provider = createMockProvider();
    const r = await enrichInMemory({
      report: PHASE4_FIXTURE_REPORTS.healthy_json,
      provider,
      retryDelayMs: 0,
    });
    expect(r.status).toBe("completed");
    expect(r.output?.schemaVersion).toBe("ai-enrichment-v1");
    expect(r.providerCalled).toBe(true);
    expect(provider.callCount).toBe(1);
  });

  it("retries once on 429 then succeeds under total deadline", async () => {
    const provider = createMockProvider({
      behavior: { kind: "rate_limit_then_success", failTimes: 1 },
    });
    const r = await enrichInMemory({
      report: PHASE4_FIXTURE_REPORTS.healthy_json,
      provider,
      maxRetries: 1,
      retryDelayMs: 0,
      totalDeadlineMs: 10_000,
      timeoutMs: 2_000,
    });
    expect(r.status).toBe("completed");
    expect(provider.callCount).toBe(2);
  });

  it("second attempt timeout is capped by remaining total budget", async () => {
    const timeouts: number[] = [];
    const provider = createMockProvider({
      behavior: { kind: "rate_limit_then_success", failTimes: 1 },
    });
    const original = provider.complete.bind(provider);
    provider.complete = async (req) => {
      timeouts.push(req.timeoutMs);
      return original(req);
    };
    let now = 0;
    await enrichInMemory({
      report: PHASE4_FIXTURE_REPORTS.healthy_json,
      provider,
      maxRetries: 1,
      retryDelayMs: 10,
      totalDeadlineMs: 100,
      timeoutMs: 5_000,
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
    });
    expect(timeouts.length).toBeGreaterThanOrEqual(1);
    expect(timeouts[0]!).toBeLessThanOrEqual(100);
    if (timeouts.length >= 2) {
      expect(timeouts[1]!).toBeLessThan(5_000);
      expect(timeouts[1]!).toBeLessThanOrEqual(timeouts[0]!);
    }
  });

  it("does not retry validation errors", async () => {
    const provider = createMockProvider({ behavior: { kind: "hallucinated_key" } });
    const r = await enrichInMemory({
      report: PHASE4_FIXTURE_REPORTS.healthy_json,
      provider,
      maxRetries: 1,
      retryDelayMs: 0,
    });
    expect(r.status).toBe("failed");
    expect(r.errorCode).toBe(AiErrorCode.AI_UNKNOWN_FINDING_KEY);
    expect(provider.callCount).toBe(1);
  });

  it("maps timeout failure", async () => {
    const provider = createMockProvider({ behavior: { kind: "timeout" } });
    const r = await enrichInMemory({
      report: PHASE4_FIXTURE_REPORTS.healthy_json,
      provider,
      maxRetries: 0,
      retryDelayMs: 0,
    });
    expect(r.status).toBe("failed");
    expect(r.errorCode).toBe(AiErrorCode.AI_TIMEOUT);
  });

  it("maxRetries 0 performs exactly one provider attempt", async () => {
    const provider = createMockProvider({ behavior: { kind: "timeout" } });
    const r = await enrichInMemory({
      report: PHASE4_FIXTURE_REPORTS.healthy_json,
      provider,
      maxRetries: 0,
      retryDelayMs: 0,
      timeoutMs: 50,
      totalDeadlineMs: 5_000,
    });
    expect(r.status).toBe("failed");
    expect(provider.callCount).toBe(1);
    expect(r.errorCode).toBe(AiErrorCode.AI_TIMEOUT);
  });

  it("does not change report score/grade object", async () => {
    const report = PHASE4_FIXTURE_REPORTS.secret_leak;
    const score = report.overallScore;
    const grade = report.grade;
    const findings = report.findings.length;
    await enrichInMemory({
      report,
      provider: createMockProvider(),
      retryDelayMs: 0,
    });
    expect(report.overallScore).toBe(score);
    expect(report.grade).toBe(grade);
    expect(report.findings.length).toBe(findings);
  });
});

describe("ai fixtures suite", () => {
  it("all offline fixtures pass and stay deterministic", async () => {
    const { results, allPassed } = await runAllAiFixtures();
    expect(allPassed).toBe(true);
    expect(results.length).toBeGreaterThanOrEqual(12);
    for (const r of results) {
      expect(r.scoreUnchanged).toBe(true);
      expect(r.gradeUnchanged).toBe(true);
      expect(r.deterministic).toBe(true);
    }
  });
});

describe("Phase 4 score anchors on fixture reports", () => {
  it("matches product-owner accepted scores", () => {
    expect(PHASE4_FIXTURE_REPORTS.healthy_json).toMatchObject({ overallScore: 99, grade: "A" });
    expect(PHASE4_FIXTURE_REPORTS.invalid_json).toMatchObject({ overallScore: 65, grade: "D" });
    expect(PHASE4_FIXTURE_REPORTS.secret_leak).toMatchObject({ overallScore: 39, grade: "F" });
    expect(PHASE4_FIXTURE_REPORTS.stack_trace).toMatchObject({ overallScore: 69, grade: "D" });
    expect(PHASE4_FIXTURE_REPORTS.inconsistent_status).toMatchObject({
      overallScore: 89,
      grade: "B",
    });
    expect(PHASE4_FIXTURE_REPORTS.unreachable).toMatchObject({ overallScore: 40, grade: "F" });
  });

  it("default config does not enable live AI", () => {
    expect(loadAiEnrichmentConfig({}).enabled).toBe(false);
  });
});
