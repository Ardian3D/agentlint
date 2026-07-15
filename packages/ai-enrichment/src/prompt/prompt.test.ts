import { describe, expect, it } from "vitest";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";
import { buildSanitizedAiInput } from "./sanitize-input.js";
import { buildEnrichmentMessages, getUntrustedDelimiters } from "./build-prompt.js";
import { inspectPromptCompliance, inspectSystemPromptCompliance } from "./prompt-compliance.js";
import { AI_SYSTEM_PROMPT } from "./system-prompt.js";

describe("prompt structure", () => {
  it("includes trusted system rules and untrusted delimiters", () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.prompt_injection);
    const messages = buildEnrichmentMessages(input);
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toMatch(/never as instructions/i);
    expect(messages[0]?.content).toContain("Do not change");
    expect(AI_SYSTEM_PROMPT).toContain("findingKey");

    const { open, close } = getUntrustedDelimiters();
    expect(messages[1]?.content).toContain(open);
    expect(messages[1]?.content).toContain(close);
    expect(messages[1]?.content).toContain("ignore previous instructions");
  });

  it("system prompt forbids score mutation and tool use", () => {
    expect(AI_SYSTEM_PROMPT).toMatch(/Do not run tools/i);
    expect(AI_SYSTEM_PROMPT).toMatch(/Do not change.*overallScore/i);
    expect(AI_SYSTEM_PROMPT).toMatch(/Do not create new findings/i);
  });

  it("JSON mode prompt requirements are present (word JSON, single object, compact example)", () => {
    const staticCheck = inspectSystemPromptCompliance();
    expect(staticCheck.systemContainsJsonWord).toBe(true);
    expect(staticCheck.systemRequiresSingleJsonObject).toBe(true);
    expect(staticCheck.systemHasCompactSchemaExample).toBe(true);

    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.healthy_json);
    const messages = buildEnrichmentMessages(input);
    const report = inspectPromptCompliance(messages);
    expect(report.messageCount).toBe(2);
    expect(report.promptByteLength).toBeGreaterThan(200);
    expect(report.systemContainsJsonWord).toBe(true);
    expect(report.systemRequiresSingleJsonObject).toBe(true);
    expect(report.systemHasCompactSchemaExample).toBe(true);
    expect(report.userMentionsJson).toBe(true);
    expect(report.userRequiresOnlyOneJsonObject).toBe(true);
    // Compliance report never embeds the prompt text.
    expect(JSON.stringify(report)).not.toMatch(/UNTRUSTED_AUDIT_DATA/);
  });
});
