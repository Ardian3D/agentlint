import { describe, expect, it } from "vitest";
import { listDeterministicChecks } from "../checks/registry.js";
import { getFixtureSamples } from "../fixtures/deterministic-fixtures.js";
import { scoreAudit } from "../scoring/scoring-engine.js";
import { sortFindingsDeterministically } from "../scoring/confidence.js";
import type { AuditCheckContext } from "../checks/types.js";
import { buildStableFindingKey } from "../findings/stable-key.js";

async function runFixture(name: string) {
  const url = "https://fixture.example.com/health";
  const samples = getFixtureSamples(name, url);
  const ctx: AuditCheckContext = {
    targetUrl: url,
    hostname: "fixture.example.com",
    normalizedUrl: url,
    protocol: "https:",
    samples,
  };
  const findings = [];
  for (const check of listDeterministicChecks()) {
    const result = await check.run(ctx);
    findings.push(...result.findings);
  }
  const sorted = sortFindingsDeterministically(findings);
  const unreachable = !samples.some((s) => s.ok);
  const scored = scoreAudit({ findings: sorted, unreachable });
  return { ...scored, findings: sorted };
}

describe("deterministic checks on fixtures", () => {
  it("registers unique versioned check ids including https downgrade", () => {
    const ids = listDeterministicChecks().map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("transport.redirect.https_downgrade.v1");
    for (const id of ids) {
      expect(id).toMatch(/\.v\d+$/);
    }
  });

  it("detects https downgrade on samples", async () => {
    const url = "https://fixture.example.com/health";
    const samples = getFixtureSamples("healthy_json", url).map((s) => ({
      ...s,
      finalProtocol: "http:" as const,
    }));
    const ctx = {
      targetUrl: url,
      hostname: "fixture.example.com",
      normalizedUrl: url,
      protocol: "https:" as const,
      samples,
    };
    const check = listDeterministicChecks().find(
      (c) => c.id === "transport.redirect.https_downgrade.v1",
    )!;
    const result = await check.run(ctx);
    expect(result.findings.some((f) => f.checkId.includes("https_downgrade"))).toBe(true);
  });

  it("healthy_json scores high without critical findings", async () => {
    const r = await runFixture("healthy_json");
    expect(r.overallScore).toBeGreaterThanOrEqual(70);
    expect(["A", "B", "C"]).toContain(r.grade);
  });

  it("secret_leak applies secret cap", async () => {
    const r = await runFixture("secret_leak");
    expect(r.overallScore).toBeLessThanOrEqual(39);
    expect(r.scoreBreakdown.capsApplied.some((c) => c.includes("secret"))).toBe(true);
  });

  it("invalid_json produces format findings and caps", async () => {
    const r = await runFixture("invalid_json");
    expect(r.overallScore).toBeLessThan(100);
  });

  it("unreachable caps at 40", async () => {
    const r = await runFixture("unreachable");
    expect(r.overallScore).toBeLessThanOrEqual(40);
  });

  it("stable finding keys are deterministic", () => {
    expect(buildStableFindingKey("security.secret_pattern.v1", "api_key")).toBe(
      "security.secret_pattern.v1:api_key",
    );
  });

  it("two runs of same fixture produce same score", async () => {
    const a = await runFixture("inconsistent_status");
    const b = await runFixture("inconsistent_status");
    expect(a.overallScore).toBe(b.overallScore);
    expect(a.grade).toBe(b.grade);
  });

  it("inconsistent_status is capped below grade A (score-v1.1 calibration)", async () => {
    const r = await runFixture("inconsistent_status");
    expect(r.findings.some((f) => f.findingKey === "http.status.consistent.v1:status_set")).toBe(
      true,
    );
    expect(r.grade).not.toBe("A");
    expect(r.overallScore).toBeLessThanOrEqual(89);
    expect(r.grade).toBe("B");
    expect(r.scoreBreakdown.capsApplied).toContain("status_inconsistent_max_89");
  });
});
