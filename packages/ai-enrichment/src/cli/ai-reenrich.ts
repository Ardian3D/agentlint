/**
 * Manual AI re-enrichment on an existing completed audit.
 *
 * - Does NOT rescan the target
 * - Does NOT create a payment
 * - Does NOT mutate score / findings / report_json
 * - Makes at most one enrichment attempt path (provider may retry once if configured)
 * - Never prints API keys, prompts, or raw bodies
 *
 * Usage (from repo root, after loading .env):
 *   pnpm --filter @agentlint/ai-enrichment exec tsx src/cli/ai-reenrich.ts --audit-id <uuid>
 *   pnpm --filter @agentlint/ai-enrichment exec tsx src/cli/ai-reenrich.ts --audit-id <uuid> --force
 *   pnpm --filter @agentlint/ai-enrichment exec tsx src/cli/ai-reenrich.ts --audit-id <uuid> --mock
 *
 * Explicit one-attempt measurement overrides (manual only — not production defaults):
 *   --timeout-ms 30000 --total-deadline-ms 40000 --max-retries 0 --max-output-tokens 900
 *
 * Live DeepSeek requires AI_ENRICHMENT_ENABLED=true and DEEPSEEK_API_KEY.
 * Offline mock: pass --mock (no network).
 *
 * Explicit approval only — not part of automated CI acceptance.
 */
import { loadRootEnvFile } from "@agentlint/config";
import { createDatabaseClient } from "@agentlint/database";
import { AiEnrichmentService } from "../service/enrichment-service.js";
import { loadAiEnrichmentConfig, type AiEnrichmentConfig } from "../service/config.js";
import { createMockProvider } from "../provider/mock-provider.js";
import { buildEnrichmentMessages } from "../prompt/build-prompt.js";
import { inspectPromptCompliance } from "../prompt/prompt-compliance.js";
import { buildSanitizedAiInput } from "../prompt/sanitize-input.js";
import { loadImmutableReportForEnrichment } from "../service/load-immutable-report.js";
import { applyCliOverrides, parseCliReenrichArgs } from "./cli-overrides.js";

async function main(): Promise<void> {
  loadRootEnvFile();
  let parsed;
  try {
    parsed = parseCliReenrichArgs(process.argv.slice(2));
  } catch (error) {
    console.error(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : "invalid args",
      }),
    );
    process.exitCode = 1;
    return;
  }

  const { auditId, force, mock, timeoutMs, totalDeadlineMs, maxRetries, maxOutputTokens } = parsed;
  if (!auditId || !/^[0-9a-f-]{36}$/i.test(auditId)) {
    console.error(
      JSON.stringify({
        ok: false,
        error:
          "usage: ai-reenrich --audit-id <uuid> [--force] [--mock] [--timeout-ms N] [--total-deadline-ms N] [--max-retries N] [--max-output-tokens N]",
      }),
    );
    process.exitCode = 1;
    return;
  }

  const hashSecret = process.env.PERSISTENCE_HASH_SECRET;
  if (!hashSecret || hashSecret.length < 16) {
    console.error(JSON.stringify({ ok: false, error: "PERSISTENCE_HASH_SECRET not configured" }));
    process.exitCode = 1;
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error(JSON.stringify({ ok: false, error: "DATABASE_URL not configured" }));
    process.exitCode = 1;
    return;
  }

  console.warn(
    mock
      ? "[ai:reenrich] Offline mock only — no DeepSeek call."
      : "[ai:reenrich] WARNING: may call DeepSeek once (or with configured retries). Explicit manual path only.",
  );

  const started = Date.now();
  const db = createDatabaseClient(databaseUrl);
  try {
    const baseConfig = loadAiEnrichmentConfig();
    let config: AiEnrichmentConfig;
    let appliedOverrides: Record<string, number> = {};
    try {
      const applied = applyCliOverrides(baseConfig, {
        timeoutMs,
        totalDeadlineMs,
        maxRetries,
        maxOutputTokens,
      });
      config = applied.config;
      appliedOverrides = applied.appliedOverrides;
    } catch (error) {
      console.error(
        JSON.stringify({
          ok: false,
          error: error instanceof Error ? error.message : "invalid overrides",
        }),
      );
      process.exitCode = 1;
      return;
    }

    if (mock) {
      config = {
        ...config,
        enabled: true,
        apiKey: "mock-not-used",
        model: "mock-offline",
      };
    }

    // Safe prompt compliance snapshot (sizes/flags only — never prompt text).
    let promptCompliance: ReturnType<typeof inspectPromptCompliance> | null = null;
    try {
      const report = await loadImmutableReportForEnrichment({ db: db.db, hashSecret }, auditId);
      const input = buildSanitizedAiInput(report);
      promptCompliance = inspectPromptCompliance(buildEnrichmentMessages(input));
    } catch {
      promptCompliance = null;
    }

    const service = new AiEnrichmentService({
      db: db.db,
      hashSecret,
      config,
      provider: mock ? createMockProvider() : undefined,
      retryDelayMs: mock ? 0 : undefined,
    });

    const result = await service.enrich({
      auditId,
      forceRetry: force,
    });

    const durationMs = Date.now() - started;
    const rec = result.record;
    // Safe operator summary only — never prompt, key, or raw output body dump.
    console.log(
      JSON.stringify({
        ok: rec.status === "completed",
        auditIdPrefix: auditId.slice(0, 8),
        status: rec.status,
        errorCode: rec.errorCode ?? null,
        providerCalled: result.providerCalled,
        reusedExisting: result.reusedExisting,
        claimed: result.claimed,
        hasValidatedOutput: rec.validatedOutput != null,
        provider: rec.provider ?? null,
        model: rec.model ?? null,
        inputTokens: rec.inputTokens ?? null,
        outputTokens: rec.outputTokens ?? null,
        estimatedCostUsd: rec.estimatedCostUsd ?? null,
        durationMs,
        providerAttempts: result.providerAttempts ?? 0,
        finishReason: result.lastFinishReason ?? null,
        // Safe shape diagnostics only (no raw body / prompt / secrets).
        diagnostics: result.lastDiagnostics ?? null,
        timing: result.lastTiming ?? null,
        requestContract: {
          model: config.model,
          maxOutputTokens: config.maxOutputTokens,
          timeoutMs: config.timeoutMs,
          totalDeadlineMs: config.totalDeadlineMs,
          maxRetries: config.maxRetries,
          stream: false,
          responseFormat: { type: "json_object" },
          endpointPath: "/chat/completions",
        },
        appliedOverrides,
        promptCompliance,
        advisory:
          rec.status === "completed" && rec.validatedOutput
            ? {
                hasSummary: Boolean(rec.validatedOutput.executiveSummary),
                priorityCount: rec.validatedOutput.topPriorities?.length ?? 0,
                planCount: rec.validatedOutput.implementationPlan?.length ?? 0,
                strengthCount: rec.validatedOutput.strengths?.length ?? 0,
                hasLimitationsNote: Boolean(rec.validatedOutput.limitationsNote),
              }
            : null,
        // Reminder: score/findings/report_json are immutable and were not written here.
        scoreUnchanged: true,
        reportJsonUnchanged: true,
      }),
    );
    if (rec.status !== "completed") {
      process.exitCode = 1;
    }
  } finally {
    await db.close().catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message.slice(0, 200) : "reenrich failed";
  console.error(JSON.stringify({ ok: false, error: message }));
  process.exitCode = 1;
});
