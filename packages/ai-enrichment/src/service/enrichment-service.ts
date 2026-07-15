import type {
  AiClaimResult,
  AiEnrichmentRecord,
  AiEnrichmentRepository,
  Database,
} from "@agentlint/database";
import { AiEnrichmentRepository as AiRepo, DEFAULT_AI_CLAIM_LEASE_MS } from "@agentlint/database";
import type { AiValidatedOutput, ReportJsonSnapshot } from "@agentlint/shared";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { createDeepSeekClient } from "../provider/deepseek-client.js";
import { AiProviderError } from "../provider/errors.js";
import type { AiProvider } from "../provider/types.js";
import {
  assertConfigReadyForLiveCall,
  loadAiEnrichmentConfig,
  type AiEnrichmentConfig,
} from "./config.js";
import { EnrichmentDeadline, sleepUntil } from "./deadline.js";
import { loadImmutableReportForEnrichment, mapLoadError } from "./load-immutable-report.js";
import { prepareAiProviderInput } from "./prepare-ai-input.js";
import { validateEnrichmentOutput } from "./validate-enrichment-output.js";

export type EnrichmentServiceDeps = {
  db: Database;
  /**
   * HMAC secret for audit/report repository hashing.
   * Required — same secret used when creating audits/reports.
   */
  hashSecret: string;
  /** Injected provider (mock in tests). When omitted and enabled, uses DeepSeek. */
  provider?: AiProvider;
  config?: AiEnrichmentConfig;
  /** Delay between retries (ms). Inject 0 in tests. */
  retryDelayMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Claim lease duration (ms). Default 120_000. Inject short values in tests. */
  claimLeaseMs?: number;
  /** Injected clock for lease / deadline tests. */
  now?: () => Date;
  /**
   * When true, skip process-local inFlight map so multi-instance tests exercise
   * DB claim only. Production should leave this false (default).
   */
  disableProcessLocalCoalesce?: boolean;
};

/**
 * Production request: only auditId (+ optional forceRetry).
 * Report is always loaded from the immutable DB snapshot.
 */
export type RunEnrichmentRequest = {
  auditId: string;
  /** When true, allow atomic re-claim from failed/skipped → pending. */
  forceRetry?: boolean;
};

export type EnrichmentResult = {
  record: AiEnrichmentRecord;
  /** True when provider.complete was invoked in this call. */
  providerCalled: boolean;
  /** True when an existing terminal/in-progress row was returned without work. */
  reusedExisting: boolean;
  /** True when this worker held the atomic DB claim for the provider call path. */
  claimed: boolean;
  /**
   * Safe response-shape diagnostics from the last provider attempt (if any).
   * Never includes raw bodies, prompts, or API keys. Not persisted.
   */
  lastDiagnostics?: import("../provider/safe-diagnostics.js").SafeProviderShapeDiagnostics | null;
  /** Provider finish_reason from last successful complete() envelope, if any. */
  lastFinishReason?: string | null;
  /** Number of provider.complete invocations in this call. */
  providerAttempts?: number;
  /** Safe request timing from last provider attempt (not persisted). */
  lastTiming?: import("../provider/timing.js").ProviderRequestTiming | null;
};

/** Process-local coalesce only — not the concurrency authority (DB claim is). */
const inFlight = new Map<string, Promise<EnrichmentResult>>();

export class AiEnrichmentService {
  private readonly db: Database;
  private readonly repo: AiEnrichmentRepository;
  private readonly hashSecret: string;
  private readonly config: AiEnrichmentConfig;
  private readonly provider: AiProvider | null;
  private readonly retryDelayMs: number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly claimLeaseMs: number;
  private readonly now: () => Date;
  private readonly disableProcessLocalCoalesce: boolean;

  constructor(deps: EnrichmentServiceDeps) {
    this.db = deps.db;
    this.repo = new AiRepo(deps.db);
    if (!deps.hashSecret || deps.hashSecret.length < 16) {
      throw new AiProviderError(
        AiErrorCode.AI_CONFIG_INVALID,
        "hashSecret is required for loading immutable reports",
        { retryable: false },
      );
    }
    this.hashSecret = deps.hashSecret;
    this.config = deps.config ?? loadAiEnrichmentConfig();
    this.retryDelayMs = deps.retryDelayMs ?? 50;
    this.sleep = deps.sleep ?? defaultSleep;
    this.claimLeaseMs = deps.claimLeaseMs ?? DEFAULT_AI_CLAIM_LEASE_MS;
    this.now = deps.now ?? (() => new Date());
    this.disableProcessLocalCoalesce = deps.disableProcessLocalCoalesce ?? false;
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
    if (!this.disableProcessLocalCoalesce) {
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

    return this.runEnrichment(request);
  }

  private async runEnrichment(request: RunEnrichmentRequest): Promise<EnrichmentResult> {
    // 1) Load immutable report from DB — never trust caller-supplied snapshots.
    let report: ReportJsonSnapshot;
    try {
      report = await loadImmutableReportForEnrichment(
        { db: this.db, hashSecret: this.hashSecret },
        request.auditId,
      );
    } catch (error) {
      throw mapLoadError(error);
    }

    // 2) Fast path: completed / non-retry terminal rows without claim
    const existing = await this.repo.findByAuditId(request.auditId);
    if (existing?.status === "completed") {
      return {
        record: existing,
        providerCalled: false,
        reusedExisting: true,
        claimed: false,
      };
    }
    if (
      existing &&
      (existing.status === "failed" || existing.status === "skipped") &&
      !request.forceRetry
    ) {
      return {
        record: existing,
        providerCalled: false,
        reusedExisting: true,
        claimed: false,
      };
    }

    // 3) Resolve provider identity for claim metadata
    const providerMeta = this.resolveProviderMeta();

    // 4) Atomic DB claim — only claimed=true may call provider / write terminal status as owner
    //    Claim returns immediately; no transaction is held across the provider HTTP call.
    const claim = await this.repo.claimForEnrichment({
      auditId: request.auditId,
      provider: providerMeta.provider,
      model: providerMeta.model,
      forceRetry: request.forceRetry,
      leaseMs: this.claimLeaseMs,
      now: this.now(),
    });

    if (!claim.claimed) {
      return this.resultForUnclaimed(claim);
    }

    // 5) Claimed: perform enrichment work (or skip/fail without provider)
    return this.executeClaimedWork(request.auditId, report, claim);
  }

  private resolveProviderMeta(): { provider: string; model: string } {
    if (!this.config.enabled) {
      return { provider: "none", model: "disabled" };
    }
    if (this.provider) {
      return { provider: this.provider.name, model: this.config.model };
    }
    return { provider: "deepseek", model: this.config.model };
  }

  private resultForUnclaimed(claim: AiClaimResult): EnrichmentResult {
    return {
      record: claim.record,
      providerCalled: false,
      reusedExisting: true,
      claimed: false,
    };
  }

  private async executeClaimedWork(
    auditId: string,
    report: ReportJsonSnapshot,
    _claim: AiClaimResult,
  ): Promise<EnrichmentResult> {
    void _claim;
    // Disabled → skipped, no provider call.
    if (!this.config.enabled) {
      const skipped = await this.repo.updateStatus(auditId, "skipped", {
        errorCode: AiErrorCode.AI_DISABLED,
        validatedOutput: null,
      });
      return {
        record: skipped,
        providerCalled: false,
        reusedExisting: false,
        claimed: true,
      };
    }

    // Enabled but no usable provider (missing key, no inject) → config failure.
    if (!this.provider) {
      const code = !this.config.apiKey.trim()
        ? AiErrorCode.AI_CONFIG_MISSING_KEY
        : AiErrorCode.AI_CONFIG_INVALID;
      const failed = await this.repo.updateStatus(auditId, "failed", { errorCode: code });
      return {
        record: failed,
        providerCalled: false,
        reusedExisting: false,
        claimed: true,
      };
    }

    if (this.provider.name === "deepseek") {
      try {
        assertConfigReadyForLiveCall(this.config);
      } catch (error) {
        const code = error instanceof AiProviderError ? error.code : AiErrorCode.AI_CONFIG_INVALID;
        const failed = await this.repo.updateStatus(auditId, "failed", { errorCode: code });
        return {
          record: failed,
          providerCalled: false,
          reusedExisting: false,
          claimed: true,
        };
      }
    }

    // Absolute deadline for prep + attempts + retry delay + validation + persist handoff.
    const deadline = new EnrichmentDeadline(this.config.totalDeadlineMs, () =>
      this.now().getTime(),
    );

    let prepared;
    try {
      deadline.assertNotExpired();
      prepared = prepareAiProviderInput(report, { maxInputBytes: this.config.maxInputBytes });
    } catch (error) {
      const code = error instanceof AiProviderError ? error.code : AiErrorCode.AI_SANITIZE_REJECTED;
      const failed = await this.repo.updateStatus(auditId, "failed", { errorCode: code });
      return {
        record: failed,
        providerCalled: false,
        reusedExisting: false,
        claimed: true,
      };
    }

    const { input, messages, knownFindingKeys } = prepared;
    const provider = this.provider;

    let providerCalled = false;
    let providerAttempts = 0;
    let lastError: AiProviderError | null = null;
    let lastDiagnostics:
      import("../provider/safe-diagnostics.js").SafeProviderShapeDiagnostics | null = null;
    let lastFinishReason: string | null = null;
    let lastTiming: import("../provider/timing.js").ProviderRequestTiming | null = null;
    let usage = { inputTokens: null as number | null, outputTokens: null as number | null };
    let modelUsed = this.config.model;
    let providerName = provider.name;

    const maxAttempts = 1 + this.config.maxRetries;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        if (attempt > 0) {
          await sleepUntil(this.retryDelayMs, {
            deadline,
            sleepImpl: this.sleep,
          });
        }

        const attemptTimeout = deadline.providerTimeoutMs(this.config.timeoutMs);
        if (attemptTimeout <= 0) {
          throw new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment total deadline exceeded", {
            retryable: false,
          });
        }

        providerCalled = true;
        providerAttempts += 1;
        const completion = await provider.complete({
          messages,
          input,
          maxOutputTokens: this.config.maxOutputTokens,
          timeoutMs: attemptTimeout,
        });
        usage = {
          inputTokens: completion.usage.inputTokens,
          outputTokens: completion.usage.outputTokens,
        };
        modelUsed = completion.model || modelUsed;
        providerName = completion.provider || providerName;
        lastFinishReason = completion.finishReason ?? null;
        if (completion.diagnostics) {
          lastDiagnostics = completion.diagnostics;
        }
        if (completion.timing) {
          lastTiming = completion.timing;
        }

        deadline.assertNotExpired("Enrichment total deadline exceeded before validation");
        const validationStarted = Date.now();
        let validated;
        try {
          validated = validateEnrichmentOutput(completion.content, knownFindingKeys, {
            diagnostics: completion.diagnostics ?? undefined,
            finishReason: completion.finishReason ?? null,
          });
        } catch (validationError) {
          const validationDurationMs = Math.max(0, Date.now() - validationStarted);
          const stage = classifyValidationFailureStage(validationError);
          if (lastTiming) {
            lastTiming = {
              ...lastTiming,
              validationDurationMs,
              failureStage: stage,
            };
          }
          if (validationError instanceof AiProviderError) {
            throw new AiProviderError(validationError.code, validationError.message, {
              retryable: validationError.retryable,
              httpStatus: validationError.httpStatus,
              diagnostics: validationError.diagnostics,
              timing: lastTiming,
            });
          }
          throw validationError;
        }
        const validationDurationMs = Math.max(0, Date.now() - validationStarted);
        if (lastTiming) {
          lastTiming = { ...lastTiming, validationDurationMs, failureStage: null };
        } else {
          lastTiming = {
            requestStartedAt: new Date().toISOString(),
            headersReceivedMs: null,
            firstBodyChunkMs: null,
            bodyCompleteMs: null,
            parseDurationMs: null,
            validationDurationMs,
            totalDurationMs: null,
            failureStage: null,
          };
        }
        const completed = await this.persistCompleted({
          auditId,
          validated,
          usage,
          model: modelUsed,
          provider: providerName,
        });
        return {
          record: completed,
          providerCalled: true,
          reusedExisting: false,
          claimed: true,
          lastDiagnostics,
          lastFinishReason,
          providerAttempts,
          lastTiming,
        };
      } catch (error) {
        lastError =
          error instanceof AiProviderError
            ? error
            : new AiProviderError(AiErrorCode.AI_INTERNAL, "Enrichment failed", {
                retryable: false,
              });
        if (lastError.diagnostics) {
          lastDiagnostics = lastError.diagnostics;
        }
        if (lastError.timing) {
          lastTiming = lastError.timing;
        }
        // Total deadline exhaustion is never retried with a fresh full timeout.
        if (lastError.code === AiErrorCode.AI_TIMEOUT && !lastError.retryable) {
          break;
        }
        if (!lastError.retryable || attempt >= maxAttempts - 1) {
          break;
        }
        if (deadline.isExpired()) {
          lastError = new AiProviderError(
            AiErrorCode.AI_TIMEOUT,
            "Enrichment total deadline exceeded",
            { retryable: false },
          );
          break;
        }
      }
    }

    const failed = await this.repo.updateStatus(auditId, "failed", {
      errorCode: lastError?.code ?? AiErrorCode.AI_INTERNAL,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      estimatedCostUsd: null,
      validatedOutput: null,
      provider: providerName,
      model: modelUsed,
    });
    return {
      record: failed,
      providerCalled,
      reusedExisting: false,
      claimed: true,
      lastDiagnostics,
      lastFinishReason,
      providerAttempts,
      lastTiming,
    };
  }

  private async persistCompleted(args: {
    auditId: string;
    validated: AiValidatedOutput;
    usage: { inputTokens: number | null; outputTokens: number | null };
    model: string;
    provider: string;
  }): Promise<AiEnrichmentRecord> {
    try {
      return await this.repo.updateStatus(args.auditId, "completed", {
        validatedOutput: args.validated,
        errorCode: null,
        inputTokens: args.usage.inputTokens,
        outputTokens: args.usage.outputTokens,
        estimatedCostUsd: null,
        provider: args.provider,
        model: args.model,
      });
    } catch (error) {
      if (error instanceof DomainError && error.code === DomainErrorCode.INVALID_INPUT) {
        return this.repo.updateStatus(args.auditId, "failed", {
          errorCode: AiErrorCode.AI_PERSISTENCE_FAILED,
          provider: args.provider,
          model: args.model,
        });
      }
      throw error;
    }
  }
}

function classifyValidationFailureStage(error: unknown): string {
  if (!(error instanceof AiProviderError)) return "schema";
  switch (error.code) {
    case AiErrorCode.AI_CONTENT_TRUNCATED:
      return "truncation";
    case AiErrorCode.AI_CONTENT_JSON_INVALID:
    case AiErrorCode.AI_CONTENT_MISSING:
    case AiErrorCode.AI_CONTENT_NOT_STRING_OR_OBJECT:
      return "content_parse";
    case AiErrorCode.AI_FORBIDDEN_FIELD:
      return "forbidden_field";
    case AiErrorCode.AI_UNKNOWN_FINDING_KEY:
      return "unknown_finding_key";
    case AiErrorCode.AI_SCHEMA_INVALID:
    case AiErrorCode.AI_EMPTY_OUTPUT:
    case AiErrorCode.AI_OVERSIZED_OUTPUT:
      return "schema";
    default:
      return "schema";
  }
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(
        new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment aborted during retry delay", {
          retryable: false,
        }),
      );
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new AiProviderError(AiErrorCode.AI_TIMEOUT, "Enrichment aborted during retry delay", {
          retryable: false,
        }),
      );
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
