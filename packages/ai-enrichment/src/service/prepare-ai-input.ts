import type { ReportJsonSnapshot } from "@agentlint/shared";
import type { AiEnrichmentInput } from "../contracts/schemas.js";
import { AI_LIMITS } from "../contracts/limits.js";
import { buildEnrichmentMessages } from "../prompt/build-prompt.js";
import {
  assertAiPayloadContainsNoSecrets,
  assertWithinByteBudget,
  buildSanitizedAiInput,
} from "../prompt/sanitize-input.js";
import type { ProviderChatMessage } from "../provider/types.js";
import { knownFindingKeysFromInput } from "./build-enrichment-input.js";

export type PrepareAiProviderInputOptions = {
  maxInputBytes?: number;
};

export type PreparedAiProviderInput = {
  input: AiEnrichmentInput;
  messages: ProviderChatMessage[];
  knownFindingKeys: ReadonlySet<string>;
};

/**
 * Single shared pre-send pipeline for production, fixtures, and smoke.
 * Always: sanitize → byte budget → secret assertion → prompt messages.
 */
export function prepareAiProviderInput(
  report: ReportJsonSnapshot,
  options: PrepareAiProviderInputOptions = {},
): PreparedAiProviderInput {
  const maxInputBytes = options.maxInputBytes ?? AI_LIMITS.maxInputBytes;
  // buildSanitizedAiInput already asserts secrets + default byte budget.
  const input = buildSanitizedAiInput(report);
  // Re-assert with explicit config budget (may be tighter than default).
  assertWithinByteBudget(input, maxInputBytes);
  assertAiPayloadContainsNoSecrets(input);
  const messages = buildEnrichmentMessages(input);
  if (messages.length < 2) {
    throw new Error("prompt construction preconditions failed: expected system + user messages");
  }
  return {
    input,
    messages,
    knownFindingKeys: knownFindingKeysFromInput(input),
  };
}
