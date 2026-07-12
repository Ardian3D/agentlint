import type { AiEnrichmentRecord, AiEnrichmentRepository, Database } from "@agentlint/database";
import { AiEnrichmentRepository as AiRepo } from "@agentlint/database";
import type { AiValidatedOutput, ReportJsonSnapshot } from "@agentlint/shared";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { AI_LIMITS } from "../contracts/limits.js";
import { buildEnrichmentMessages } from "../prompt/build-prompt.js";
import {
  assertAiPayloadContainsNoSecrets,
  assertWithinByteBudget,
  buildSanitizedAiInput,
} from "../prompt/sanitize-input.js";
import { createDeepSeekClient } from "../provider/deepseek-client.js";
import { AiProviderError } from "../provider/errors.js";
import type { AiProvider } from "../provider/types.js";
import {
  assertConfigReadyForLiveCall,
  loadAiEnrichmentConfig,
  type AiEnrichmentConfig,
} from "./config.js";
import { knownFindingKeysFromInput } from "./build-enrichment-input.js";
import { validateEnrichmentOutput } from "./validate-enrichment-output.js";

export type EnrichmentServiceDeps = {
  db: Database;
  /** Injected provider (mock in tests). When omitted and enabled, uses DeepSeek. */
  provider?: AiProvider;
  config?: AiEnrichmentConfig;
  /** Delay between retries (ms). Inject 0 in tests. */
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type RunEnrichmentRequest = {
  auditId: string;
  report: ReportJsonSnapshot;
  /** When true, allow re-run from failed/skipped → pending. */
  forceRetry?: boolean;
};

export type EnrichmentResult = {
  record: AiEnrichmentRecord;
  /** True when provider.complete was invoked in this call. */
  providerCalled: boolean;
  /** True when an existing terminal row was returned without work. */
  reusedExisting: boolean;
};

const inFlight = new Map<string, Promise<EnrichmentResult>>();

export class AiEnrichmentService {
  private readonly repo: AiEnrichmentRepository;
  private readonly config: AiEnrichmentConfig;
  private readonly provider: AiProvider | null;
  private readonly retryDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(deps: EnrichmentServiceDeps) {
    this.repo = new AiRepo(deps.db);
    this.config = deps.config ?? loadAiEnrichmentConfig();
    this.retryDelayMs = deps.retryDelayMs ?? 50;
    this.sleep = deps.sleep ?? defaultSleep;
    if (deps.provider) {
      this.provider = deps.provider;
    } else if (this.config.enabled && this.config.apiKey.trim()) {
      this.provider = createDeepSeekClient({
        apiKey: this.config.apiKey,
        baseUrl: this.config.baseUrl,
        model: this.config.model,
      });
    } else {
      this.provider = null;
    }
  }

  async enrich(request: RunEnrichmentRequest): Promise<EnrichmentResult> {
    if (request.report.status !== "completed") {
      throw new AiProviderError(
        AiErrorCode.AI_AUDIT_NOT_COMPLETED,
        "Only completed deterministic audits can be enriched",
        { retryable: false },
      );
    }
    if (request.report.auditId !== request.auditId) {
      throw new AiProviderError(AiErrorCode.AI_INTERNAL, "auditId mismatch with report", {
        retryable: false,
      });
    }

    const existingFlight = inFlight.get(request.auditId);
    if (existingFlight) {
      return existingFlight;
    }

    const run = this.runEnrichment(request).finally(() => {
      inFlight.delete(request.auditId);
    });
    inFlight.set(request.auditId, run);
    return run;
  }

  private async runEnrichment(request: RunEnrichmentRequest): Promise<EnrichmentResult> {
    const existing = await this.repo.findByAuditId(request.auditId);

    if (existing?.status === "completed") {
      return { record: existing, providerCalled: false, reusedExisting: true };
    }

    if (existing?.status === "pending") {
      return { record: existing, providerCalled: false, reusedExisting: true };
    }

    if (
      existing &&
      (existing.status === "failed" || existing.status === "skipped") &&
      !request.forceRetry
    ) {
      return { record: existing, providerCalled: false, reusedExisting: true };
    }

    // Disabled → skipped, no provider call.
    if (!this.config.enabled) {
      const record = await this.claimOrCreate(request.auditId, existing, request.forceRetry, {
        provider: "none",
        model: "disabled",
      });
      if (record.status === "completed" || record.status === "failed") {
        return { record, providerCalled: false, reusedExisting: true };
      }
      const skipped = await this.repo.updateStatus(request.auditId, "skipped", {
        errorCode: AiErrorCode.AI_DISABLED,
        validatedOutput: null,
      });
      return { record: skipped, providerCalled: false, reusedExisting: false };
    }

    // Enabled but no usable provider (missing key, no inject) → config failure, no call.
    if (!this.provider) {
      const code = !this.config.apiKey.trim()
        ? AiErrorCode.AI_CONFIG_MISSING_KEY
        : AiErrorCode.AI_CONFIG_INVALID;
      const record = await this.claimOrCreate(request.auditId, existing, request.forceRetry, {
        provider: "deepseek",
        model: this.config.model,
      });
      if (record.status !== "pending") {
        return { record, providerCalled: false, reusedExisting: true };
      }
      const failed = await this.repo.updateStatus(request.auditId, "failed", {
        errorCode: code,
      });
      return { record: failed, providerCalled: false, reusedExisting: false };
    }

    // Live DeepSeek path still requires key when provider is the real client.
    if (this.provider.name === "deepseek") {
      try {
        assertConfigReadyForLiveCall(this.config);
      } catch (error) {
        const code = error instanceof AiProviderError ? error.code : AiErrorCode.AI_CONFIG_INVALID;
        const record = await this.claimOrCreate(request.auditId, existing, request.forceRetry, {
          provider: "deepseek",
          model: this.config.model,
        });
        if (record.status !== "pending") {
          return { record, providerCalled: false, reusedExisting: true };
        }
        const failed = await this.repo.updateStatus(request.auditId, "failed", { errorCode: code });
        return { record: failed, providerCalled: false, reusedExisting: false };
      }
    }

    const claim = await this.claimOrCreate(request.auditId, existing, request.forceRetry, {
      provider: this.provider.name,
      model: this.config.model,
    });
    if (claim.status === "completed") {
      return { record: claim, providerCalled: false, reusedExisting: true };
    }
    if (claim.status !== "pending") {
      // Lost race to another worker that finished
      return { record: claim, providerCalled: false, reusedExisting: true };
    }

    let input;
    try {
      input = buildSanitizedAiInput(request.report);
      assertWithinByteBudget(input, this.config.maxInputBytes);
      assertAiPayloadContainsNoSecrets(input);
    } catch (error) {
      const code = error instanceof AiProviderError ? error.code : AiErrorCode.AI_SANITIZE_REJECTED;
      const failed = await this.repo.updateStatus(request.auditId, "failed", { errorCode: code });
      return { record: failed, providerCalled: false, reusedExisting: false };
    }

    const knownKeys = knownFindingKeysFromInput(input);
    const messages = buildEnrichmentMessages(input);

    let providerCalled = false;
    let lastError: AiProviderError | null = null;
    let usage = { inputTokens: null as number | null, outputTokens: null as number | null };
    let modelUsed = this.config.model;

    const maxAttempts = 1 + this.config.maxRetries;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        if (attempt > 0) {
          await this.sleep(this.retryDelayMs);
        }
        providerCalled = true;
        const completion = await this.provider.complete({
          messages,
          input,
          maxOutputTokens: this.config.maxOutputTokens,
          timeoutMs: this.config.timeoutMs,
        });
        usage = {
          inputTokens: completion.usage.inputTokens,
          outputTokens: completion.usage.outputTokens,
        };
        modelUsed = completion.model || modelUsed;

        const validated = validateEnrichmentOutput(completion.content, knownKeys);
        const completed = await this.persistCompleted({
          auditId: request.auditId,
          validated,
          usage,
          model: modelUsed,
        });
        return { record: completed, providerCalled: true, reusedExisting: false };
      } catch (error) {
        lastError =
          error instanceof AiProviderError
            ? error
            : new AiProviderError(AiErrorCode.AI_INTERNAL, "Enrichment failed", {
                retryable: false,
              });
        if (!lastError.retryable || attempt >= maxAttempts - 1) {
          break;
        }
      }
    }

    const failed = await this.repo.updateStatus(request.auditId, "failed", {
      errorCode: lastError?.code ?? AiErrorCode.AI_INTERNAL,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      estimatedCostUsd: null,
      validatedOutput: null,
    });
    return { record: failed, providerCalled, reusedExisting: false };
  }

  private async persistCompleted(args: {
    auditId: string;
    validated: AiValidatedOutput;
    usage: { inputTokens: number | null; outputTokens: number | null };
    model: string;
  }): Promise<AiEnrichmentRecord> {
    try {
      return await this.repo.updateStatus(args.auditId, "completed", {
        validatedOutput: args.validated,
        errorCode: null,
        inputTokens: args.usage.inputTokens,
        outputTokens: args.usage.outputTokens,
        estimatedCostUsd: null,
      });
    } catch (error) {
      if (error instanceof DomainError && error.code === DomainErrorCode.INVALID_INPUT) {
        return this.repo.updateStatus(args.auditId, "failed", {
          errorCode: AiErrorCode.AI_PERSISTENCE_FAILED,
        });
      }
      throw error;
    }
  }

  private async claimOrCreate(
    auditId: string,
    existing: AiEnrichmentRecord | null,
    forceRetry: boolean | undefined,
    meta: { provider: string; model: string },
  ): Promise<AiEnrichmentRecord> {
    if (existing && forceRetry && (existing.status === "failed" || existing.status === "skipped")) {
      return this.repo.updateStatus(auditId, "pending", {
        errorCode: null,
        validatedOutput: null,
        inputTokens: null,
        outputTokens: null,
        estimatedCostUsd: null,
      });
    }

    if (existing) {
      return existing;
    }

    try {
      return await this.repo.create({
        auditId,
        provider: meta.provider,
        model: meta.model,
        status: "pending",
      });
    } catch (error) {
      if (error instanceof DomainError && error.code === DomainErrorCode.CONFLICT) {
        const again = await this.repo.findByAuditId(auditId);
        if (again) return again;
      }
      throw error;
    }
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Offline enrichment without persistence — used by ai:fixture.
 * Does not call network; expects an injected mock provider.
 */
export async function enrichInMemory(args: {
  report: ReportJsonSnapshot;
  provider: AiProvider;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<{
  status: "completed" | "failed";
  output: AiValidatedOutput | null;
  errorCode: string | null;
  providerCalled: boolean;
  callCount?: number;
}> {
  const sleep = args.sleep ?? defaultSleep;
  const maxRetries = args.maxRetries ?? AI_LIMITS.maxRetries;
  const retryDelayMs = args.retryDelayMs ?? 0;

  let input;
  try {
    input = buildSanitizedAiInput(args.report);
  } catch (error) {
    return {
      status: "failed",
      output: null,
      errorCode: error instanceof AiProviderError ? error.code : AiErrorCode.AI_SANITIZE_REJECTED,
      providerCalled: false,
    };
  }

  const knownKeys = knownFindingKeysFromInput(input);
  const messages = buildEnrichmentMessages(input);
  const maxAttempts = 1 + maxRetries;
  let lastError: AiProviderError | null = null;
  let providerCalled = false;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      if (attempt > 0) await sleep(retryDelayMs);
      providerCalled = true;
      const completion = await args.provider.complete({
        messages,
        input,
        maxOutputTokens: AI_LIMITS.maxOutputTokens,
        timeoutMs: args.timeoutMs ?? AI_LIMITS.defaultTimeoutMs,
      });
      const output = validateEnrichmentOutput(completion.content, knownKeys);
      return { status: "completed", output, errorCode: null, providerCalled };
    } catch (error) {
      lastError =
        error instanceof AiProviderError
          ? error
          : new AiProviderError(AiErrorCode.AI_INTERNAL, "failed", { retryable: false });
      if (!lastError.retryable || attempt >= maxAttempts - 1) break;
    }
  }

  return {
    status: "failed",
    output: null,
    errorCode: lastError?.code ?? AiErrorCode.AI_INTERNAL,
    providerCalled,
  };
}
