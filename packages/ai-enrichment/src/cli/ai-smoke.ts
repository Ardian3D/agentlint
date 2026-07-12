/**
 * Optional live DeepSeek smoke — NOT part of automated acceptance.
 * Requires AI_ENRICHMENT_ENABLED=true and DEEPSEEK_API_KEY.
 * May incur API cost. Never prints prompts or API keys.
 */
import { loadRootEnvFile } from "@agentlint/config";
import { loadAiEnrichmentConfig } from "../service/config.js";
import { createDeepSeekClient } from "../provider/deepseek-client.js";
import { buildEnrichmentMessages } from "../prompt/build-prompt.js";
import { buildSanitizedAiInput } from "../prompt/sanitize-input.js";
import { validateEnrichmentOutput } from "../service/validate-enrichment-output.js";
import { knownFindingKeysFromInput } from "../service/build-enrichment-input.js";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";

async function main(): Promise<void> {
  loadRootEnvFile();
  console.warn(
    "[ai:smoke] WARNING: This may call DeepSeek and incur cost. Not required for Phase 5 acceptance.",
  );

  const config = loadAiEnrichmentConfig();
  if (!config.enabled) {
    console.error("AI_ENRICHMENT_ENABLED must be true for smoke");
    process.exitCode = 1;
    return;
  }
  if (!config.apiKey.trim()) {
    console.error("DEEPSEEK_API_KEY is required for smoke");
    process.exitCode = 1;
    return;
  }

  const report = PHASE4_FIXTURE_REPORTS.healthy_json;
  const input = buildSanitizedAiInput(report);
  const provider = createDeepSeekClient({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
    model: config.model,
  });

  const completion = await provider.complete({
    messages: buildEnrichmentMessages(input),
    input,
    maxOutputTokens: config.maxOutputTokens,
    timeoutMs: config.timeoutMs,
  });

  const output = validateEnrichmentOutput(completion.content, knownFindingKeysFromInput(input));

  console.log(
    JSON.stringify({
      ok: true,
      model: completion.model,
      schemaVersion: output.schemaVersion,
      priorities: output.topPriorities.length,
      inputTokens: completion.usage.inputTokens,
      outputTokens: completion.usage.outputTokens,
      // Never print prompt or API key
    }),
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message.slice(0, 200) : "smoke failed";
  console.error(message);
  process.exitCode = 1;
});
