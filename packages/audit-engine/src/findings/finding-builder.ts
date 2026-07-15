import type { FindingDomain } from "@agentlint/shared";
import { getTemplate } from "./catalog.js";
import { evidenceItem, redactEvidenceList } from "./evidence.js";
import { buildStableFindingKey } from "./stable-key.js";

export type BuildFindingInput = {
  checkId: string;
  evidenceKey: string;
  evidence?: Array<{ label: string; value: string; redacted?: boolean }>;
  summaryOverride?: string;
  titleOverride?: string;
  remediationOverride?: string;
  penaltyOverride?: number;
  severityOverride?: FindingDomain["severity"];
  confidenceOverride?: FindingDomain["confidence"];
};

export function buildFinding(input: BuildFindingInput): FindingDomain {
  const template = getTemplate(input.checkId);
  if (!template) {
    throw new Error(`Unknown finding template for checkId=${input.checkId}`);
  }
  const penalty = Math.min(
    template.maxPenalty,
    Math.max(0, input.penaltyOverride ?? template.defaultPenalty),
  );
  const evidence = redactEvidenceList(
    (input.evidence ?? [{ label: "check", value: input.evidenceKey, redacted: false }]).map((e) =>
      evidenceItem(e.label, e.value, e.redacted ?? false),
    ),
  );

  return {
    findingKey: buildStableFindingKey(input.checkId, input.evidenceKey),
    checkId: input.checkId,
    severity: input.severityOverride ?? template.severity,
    category: template.category,
    title: input.titleOverride ?? template.title,
    summary: input.summaryOverride ?? template.summary,
    evidence,
    remediation: input.remediationOverride ?? template.remediation,
    penalty,
    confidence: input.confidenceOverride ?? template.confidence,
    source: "deterministic",
    references: [],
  };
}
