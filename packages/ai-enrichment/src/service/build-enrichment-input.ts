import type { ReportJsonSnapshot } from "@agentlint/shared";
import type { AiEnrichmentInput } from "../contracts/schemas.js";
import { buildSanitizedAiInput } from "../prompt/sanitize-input.js";

export function buildEnrichmentInput(report: ReportJsonSnapshot): AiEnrichmentInput {
  return buildSanitizedAiInput(report);
}

export function knownFindingKeysFromInput(input: AiEnrichmentInput): Set<string> {
  return new Set(input.findings.map((f) => f.findingKey));
}
