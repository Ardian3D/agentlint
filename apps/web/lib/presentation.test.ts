import { describe, expect, it } from "vitest";
import {
  aiStatusDetail,
  aiStatusLabel,
  gradeDescription,
  groupFindingsBySeverity,
  safeDisplayUrl,
  shareReportPath,
} from "./presentation";
import type { PublicFinding } from "@agentlint/shared";

const sampleFinding = (severity: PublicFinding["severity"], key: string): PublicFinding => ({
  findingKey: key,
  checkId: key,
  severity,
  category: "security_hygiene",
  title: "Sample",
  summary: "Summary",
  evidence: [],
  remediation: "Fix it",
  confidence: "medium",
  source: "deterministic",
  references: [],
});

describe("presentation helpers", () => {
  it("describes grades without relying on color alone", () => {
    expect(gradeDescription("A")).toMatch(/Strong/i);
    expect(gradeDescription("B")).toMatch(/Good/i);
    expect(gradeDescription("F")).toMatch(/Weak|critical/i);
  });

  it("groups findings by severity order", () => {
    const groups = groupFindingsBySeverity([
      sampleFinding("info", "i1"),
      sampleFinding("critical", "c1"),
      sampleFinding("medium", "m1"),
    ]);
    expect(groups.map((g) => g.severity)).toEqual(["critical", "medium", "info"]);
  });

  it("truncates long display URLs safely", () => {
    const long = "https://example.com/" + "a".repeat(80);
    const short = safeDisplayUrl(long, 40);
    expect(short.length).toBeLessThanOrEqual(40);
    expect(short.endsWith("…")).toBe(true);
  });

  it("builds share paths with encoded handles only", () => {
    expect(shareReportPath("abc123")).toBe("/reports/abc123");
    expect(shareReportPath("a/b")).toBe("/reports/a%2Fb");
  });

  it("labels AI advisory states honestly and distinctly", () => {
    expect(aiStatusLabel("completed")).toMatch(/available/i);
    expect(aiStatusLabel("pending")).toMatch(/Preparing AI guidance/i);
    expect(aiStatusLabel("failed")).toMatch(/could not be generated/i);
    expect(aiStatusLabel("failed")).toMatch(/deterministic audit remains complete/i);
    expect(aiStatusLabel("skipped")).toMatch(/not enabled/i);
    expect(aiStatusLabel("not_requested")).toMatch(/earlier report|unavailable for this earlier/i);
    // Failed/skipped/legacy must not collapse to the same primary phrase.
    const labels = [
      aiStatusLabel("failed"),
      aiStatusLabel("skipped"),
      aiStatusLabel("not_requested"),
      aiStatusLabel("pending"),
    ];
    expect(new Set(labels).size).toBe(4);
  });

  it("avoids nested duplicate fallback detail for terminal AI states", () => {
    expect(aiStatusDetail("completed")).toBeNull();
    expect(aiStatusDetail("failed")).toBeNull();
    expect(aiStatusDetail("skipped")).toBeNull();
    expect(aiStatusDetail("not_requested")).toBeNull();
    // Pending detail supports the loader; not a second “unavailable” card.
    expect(aiStatusDetail("pending")).toMatch(/analyzing the audit findings/i);
  });
});
