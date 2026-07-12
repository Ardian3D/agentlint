import { describe, expect, it } from "vitest";
import { scoreAudit } from "./scoring-engine.js";
import { gradeFromScore } from "./grade.js";
import { buildFinding } from "../findings/finding-builder.js";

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
});
