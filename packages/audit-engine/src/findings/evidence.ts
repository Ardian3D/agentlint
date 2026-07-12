import type { FindingEvidenceItem } from "@agentlint/shared";
import { forceRedactEvidence } from "@agentlint/database";

const MAX_VALUE = 500;

/** Build a single evidence item; force redaction when sensitive. */
export function evidenceItem(label: string, value: string, redacted = false): FindingEvidenceItem {
  const safeValue = value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE)}…` : value;
  return { label: label.slice(0, 200), value: safeValue, redacted };
}

export function redactEvidenceList(items: FindingEvidenceItem[]): FindingEvidenceItem[] {
  return forceRedactEvidence(items).slice(0, 20);
}
