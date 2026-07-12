import type { FindingDomain, Grade } from "@agentlint/shared";

export function buildExecutiveSummary(input: {
  overallScore: number | null;
  grade: Grade | null;
  findings: FindingDomain[];
  status: string;
}): string {
  if (input.status !== "completed" || input.overallScore == null || !input.grade) {
    return `Deterministic audit finished with status ${input.status}. No readiness score was produced.`;
  }
  const critical = input.findings.filter((f) => f.severity === "critical").length;
  const high = input.findings.filter((f) => f.severity === "high").length;
  return `Agent readiness score ${input.overallScore}/100 (grade ${input.grade}). Findings: ${input.findings.length} total (${critical} critical, ${high} high).`;
}
