import type { ProviderChatMessage } from "../provider/types.js";
import { AI_SYSTEM_PROMPT } from "./system-prompt.js";

/**
 * Safe JSON-mode / prompt contract checks for operators and tests.
 * Never returns prompt text — only boolean flags and sizes.
 */
export type PromptComplianceReport = {
  messageCount: number;
  promptByteLength: number;
  systemContainsJsonWord: boolean;
  systemRequiresSingleJsonObject: boolean;
  systemHasCompactSchemaExample: boolean;
  userMentionsJson: boolean;
  userRequiresOnlyOneJsonObject: boolean;
};

export function inspectPromptCompliance(messages: ProviderChatMessage[]): PromptComplianceReport {
  const system = messages.find((m) => m.role === "system")?.content ?? "";
  const user = messages.find((m) => m.role === "user")?.content ?? "";
  const promptByteLength = Buffer.byteLength(messages.map((m) => m.content).join("\n"), "utf8");

  return {
    messageCount: messages.length,
    promptByteLength,
    systemContainsJsonWord: /\bJSON\b/i.test(system),
    systemRequiresSingleJsonObject: /return only one JSON object/i.test(system),
    systemHasCompactSchemaExample:
      system.includes('"schemaVersion":"ai-enrichment-v1"') && system.includes("Compact example"),
    userMentionsJson: /\bJSON\b/i.test(user),
    userRequiresOnlyOneJsonObject: /return only one JSON object/i.test(user),
  };
}

/** Static check against the trusted system prompt constant (no audit data). */
export function inspectSystemPromptCompliance(): Omit<
  PromptComplianceReport,
  "messageCount" | "promptByteLength" | "userMentionsJson" | "userRequiresOnlyOneJsonObject"
> {
  return {
    systemContainsJsonWord: /\bJSON\b/i.test(AI_SYSTEM_PROMPT),
    systemRequiresSingleJsonObject: /return only one JSON object/i.test(AI_SYSTEM_PROMPT),
    systemHasCompactSchemaExample:
      AI_SYSTEM_PROMPT.includes('"schemaVersion":"ai-enrichment-v1"') &&
      AI_SYSTEM_PROMPT.includes("Compact example"),
  };
}
