import { describe, expect, it } from "vitest";
import { scoreAudit } from "./scoring-engine.js";
import { gradeFromScore } from "./grade.js";
import { applyScoreCaps } from "./penalties.js";
import { buildFinding } from "../findings/finding-builder.js";
import { SCORE_VERSION } from "../engine/versions.js";

describe("scoreAudit pure function", () => {
  it("is deterministic regardless of finding order", () => {
    const a = buildFinding({
      checkId: "http.status.consistent.v1",
      evidenceKey: "status_set",
    });
    const b = buildFinding({
      checkId: "security.stack_trace.v1",
      evidenceKey: "sample_0",
    });
    const r1 = scoreAudit({ findings: [a, b] });
    const r2 = scoreAudit({ findings: [b, a] });
    expect(r1.overallScore).toBe(r2.overallScore);
    expect(r1.grade).toBe(r2.grade);
    expect(r1.scoreBreakdown).toEqual(r2.scoreBreakdown);
  });

  it("clamps score to 0–100 and applies critical cap", () => {
    const critical = buildFinding({
      checkId: "http.reachable.v1",
      evidenceKey: "unreachable",
    });
    const r = scoreAudit({ findings: [critical], unreachable: true });
    expect(r.overallScore).toBeLessThanOrEqual(40);
    expect(r.overallScore).toBeGreaterThanOrEqual(0);
    expect(r.scoreBreakdown.capsApplied.length).toBeGreaterThan(0);
  });

  it("maps grades per PRD thresholds", () => {
    expect(gradeFromScore(95)).toBe("A");
    expect(gradeFromScore(85)).toBe("B");
    expect(gradeFromScore(75)).toBe("C");
    expect(gradeFromScore(55)).toBe("D");
    expect(gradeFromScore(10)).toBe("F");
  });

  it("does not double-penalize identical finding keys", () => {
    const f = buildFinding({
      checkId: "http.content_type.present.v1",
      evidenceKey: "sample_0",
    });
    const once = scoreAudit({ findings: [f] });
    const twice = scoreAudit({ findings: [f, { ...f }] });
    expect(once.overallScore).toBe(twice.overallScore);
  });

  it("healthy empty findings score 100 grade A", () => {
    const r = scoreAudit({ findings: [] });
    expect(r.overallScore).toBe(100);
    expect(r.grade).toBe("A");
  });

  it("uses score-v1.1 model version", () => {
    const r = scoreAudit({ findings: [] });
    expect(SCORE_VERSION).toBe("score-v1.1");
    expect(r.scoreBreakdown.scoreVersion).toBe("score-v1.1");
  });
});

describe("score-v1.1 status consistency calibration", () => {
  it("mixed 2xx + 5xx inconsistent status cannot receive grade A", () => {
    const status = buildFinding({
      checkId: "http.status.consistent.v1",
      evidenceKey: "status_set",
      severityOverride: "medium",
      penaltyOverride: 8,
      evidence: [
        { label: "statuses", value: "200,503", redacted: false },
        { label: "successRatio", value: "2/3", redacted: false },
      ],
    });
    // Minor companion findings similar to offline fixture noise
    const openapi = buildFinding({
      checkId: "docs.openapi.hint.v1",
      evidenceKey: "missing",
    });
    const errorEnv = buildFinding({
      checkId: "response.error.machine_readable.v1",
      evidenceKey: "json_without_envelope",
    });

    const r = scoreAudit({ findings: [status, openapi, errorEnv] });
    expect(status.findingKey).toBe("http.status.consistent.v1:status_set");
    expect(r.grade).not.toBe("A");
    expect(r.overallScore).toBeLessThanOrEqual(89);
    expect(r.scoreBreakdown.capsApplied).toContain("status_inconsistent_max_89");
    // Ideal target for mixed success/error without severe ratio: grade B ceiling
    expect(r.overallScore).toBeGreaterThanOrEqual(80);
    expect(r.grade).toBe("B");
  });

  it("applies documented status inconsistency penalty and max-B cap", () => {
    const status = buildFinding({
      checkId: "http.status.consistent.v1",
      evidenceKey: "status_set",
    });
    expect(status.findingKey).toBe("http.status.consistent.v1:status_set");
    expect(status.penalty).toBe(8);

    const { score, capsApplied } = applyScoreCaps(97, [status]);
    expect(capsApplied).toContain("status_inconsistent_max_89");
    expect(score).toBe(89);
    expect(gradeFromScore(score)).toBe("B");
  });

  it("stable 2xx samples (no status-consistent finding) are not status-capped", () => {
    const openapi = buildFinding({
      checkId: "docs.openapi.hint.v1",
      evidenceKey: "missing",
    });
    const requestId = buildFinding({
      checkId: "observability.request_id.v1",
      evidenceKey: "not_observed",
    });
    const r = scoreAudit({ findings: [openapi, requestId] });
    expect(r.scoreBreakdown.capsApplied).not.toContain("status_inconsistent_max_89");
    expect(r.scoreBreakdown.capsApplied).not.toContain("status_inconsistent_severe_max_79");
    expect(r.grade).toBe("A");
    expect(r.overallScore).toBeGreaterThanOrEqual(90);
  });

  it("input order does not change score for status inconsistency sets", () => {
    const status = buildFinding({
      checkId: "http.status.consistent.v1",
      evidenceKey: "status_set",
    });
    const openapi = buildFinding({
      checkId: "docs.openapi.hint.v1",
      evidenceKey: "missing",
    });
    const errorEnv = buildFinding({
      checkId: "response.error.machine_readable.v1",
      evidenceKey: "json_without_envelope",
    });
    const a = scoreAudit({ findings: [status, openapi, errorEnv] });
    const b = scoreAudit({ findings: [errorEnv, status, openapi] });
    const c = scoreAudit({ findings: [openapi, errorEnv, status] });
    expect(a.overallScore).toBe(b.overallScore);
    expect(b.overallScore).toBe(c.overallScore);
    expect(a.grade).toBe(c.grade);
    expect(a.scoreBreakdown.capsApplied.sort()).toEqual(c.scoreBreakdown.capsApplied.sort());
  });

  it("existing critical / secret / unreachable caps still apply", () => {
    const unreachable = buildFinding({
      checkId: "http.reachable.v1",
      evidenceKey: "unreachable",
    });
    const secret = buildFinding({
      checkId: "security.secret_pattern.v1",
      evidenceKey: "api_key_field",
    });
    const rUnreach = scoreAudit({ findings: [unreachable], unreachable: true });
    expect(rUnreach.overallScore).toBeLessThanOrEqual(40);
    expect(rUnreach.scoreBreakdown.capsApplied).toContain("unreachable_max_40");
    expect(rUnreach.scoreBreakdown.capsApplied).toContain("critical_max_49");

    const rSecret = scoreAudit({ findings: [secret] });
    expect(rSecret.overallScore).toBeLessThanOrEqual(39);
    expect(rSecret.scoreBreakdown.capsApplied).toContain("secret_leak_max_39");
    expect(rSecret.scoreBreakdown.capsApplied).toContain("critical_max_49");
  });

  it("severe status inconsistency (high severity) caps at grade C (max 79)", () => {
    const severe = buildFinding({
      checkId: "http.status.consistent.v1",
      evidenceKey: "status_set",
      severityOverride: "high",
      penaltyOverride: 10,
      evidence: [
        { label: "statuses", value: "200,500,503", redacted: false },
        { label: "successRatio", value: "1/3", redacted: false },
      ],
    });
    const r = scoreAudit({ findings: [severe] });
    expect(severe.findingKey).toBe("http.status.consistent.v1:status_set");
    expect(r.overallScore).toBeLessThanOrEqual(79);
    expect(r.grade).not.toBe("A");
    expect(r.grade).not.toBe("B");
    expect(["C", "D", "F"]).toContain(r.grade);
    expect(r.scoreBreakdown.capsApplied).toContain("status_inconsistent_max_89");
    expect(r.scoreBreakdown.capsApplied).toContain("status_inconsistent_severe_max_79");
  });
});
