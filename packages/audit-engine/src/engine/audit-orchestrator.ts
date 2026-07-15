import {
  AuditRepository,
  AuditRunRepository,
  AuditTargetRepository,
  FindingRepository,
  ReportPersistenceService,
  hashRequestFingerprint,
  type DatabaseClient,
} from "@agentlint/database";
import {
  DomainError,
  DomainErrorCode,
  type AuditInputSnapshot,
  type FindingDomain,
  type ReportJsonSnapshot,
} from "@agentlint/shared";
import { createSafeHttpClient } from "../safe-http/safe-http-client.js";
import { parseTargetUrl } from "../target-guard/parse-target-url.js";
import { TargetSafetyError } from "../target-guard/errors.js";
import { createTargetSafetyGuard } from "../target-guard/target-safety-guard.js";
import { listDeterministicChecks } from "../checks/registry.js";
import { scoreAudit } from "../scoring/scoring-engine.js";
import { sortFindingsDeterministically } from "../scoring/confidence.js";
import { buildSamplePlan, resolveDiscoveryCandidates } from "../sampling/sample-plan.js";
import {
  createLiveSampleExecutor,
  sampleToRunMetadata,
  type SampleExecutor,
  type SampleResult,
} from "../sampling/execute-sample.js";
import { buildBaseLimitations, mergeLimitations } from "../report/limitations.js";
import {
  buildReportSnapshot,
  estimateMedian,
  estimateP95,
} from "../report/build-report-snapshot.js";
import { buildEndpointOutcomeFromSamples } from "../report/endpoint-outcome-from-samples.js";
import { ENGINE_VERSION, SCORE_VERSION } from "./versions.js";
import {
  parseProductionAuditRequest,
  type DeterministicAuditRequest,
  type DeterministicAuditResult,
  type PreparedAudit,
} from "./audit-result.js";
import { mapTargetSafetyToTerminal, isTargetSafetyError } from "./errors.js";
import type { EngineAuditContext } from "./audit-context.js";
import { canonicalRequestUrlForFingerprint, toPersistedDisplayUrl } from "./url-privacy.js";

/** Public production deps — no transport / fixture injection. */
export type AuditOrchestratorDeps = {
  db: DatabaseClient;
  hashSecret: string;
  now?: () => Date;
};

/**
 * @internal Test/fixture hooks. Never pass from production factories.
 * Only {@link createAuditOrchestratorForTests} / fixture runner may set these.
 */
export type AuditOrchestratorInternalHooks = {
  sampleExecutor?: SampleExecutor;
  /** Offline samples — skips live network and TargetSafetyGuard DNS. */
  fixtureSamples?: SampleResult[];
  fixtureMode?: boolean;
};

export class AuditOrchestrator {
  private readonly audits: AuditRepository;
  private readonly targets: AuditTargetRepository;
  private readonly runs: AuditRunRepository;
  private readonly findings: FindingRepository;
  private readonly reports: ReportPersistenceService;
  private readonly now: () => Date;
  private readonly hooks: AuditOrchestratorInternalHooks;

  /**
   * Prefer {@link AuditOrchestrator.create} for production.
   * Second argument is for internal fixture/test modules only (not part of public API surface).
   */
  constructor(
    private readonly deps: AuditOrchestratorDeps,
    hooks: AuditOrchestratorInternalHooks = {},
  ) {
    this.audits = new AuditRepository(deps.db.db, deps.hashSecret);
    this.targets = new AuditTargetRepository(deps.db.db);
    this.runs = new AuditRunRepository(deps.db.db);
    this.findings = new FindingRepository(deps.db.db);
    this.reports = new ReportPersistenceService({
      client: deps.db,
      hashSecret: deps.hashSecret,
    });
    this.now = deps.now ?? (() => new Date());
    // Production create() always passes empty hooks — strip accidental injection defensively
    this.hooks = hooks;
  }

  /** Production constructor — always live SafeHttpClient, never accepts hooks. */
  static create(deps: AuditOrchestratorDeps): AuditOrchestrator {
    return new AuditOrchestrator({ db: deps.db, hashSecret: deps.hashSecret, now: deps.now }, {});
  }

  /**
   * Create (or reuse) a pending audit without running network samples.
   * Used by the public async API so HTTP can return 202 quickly.
   */
  async prepare(rawRequest: DeterministicAuditRequest): Promise<PreparedAudit> {
    const request = parseProductionAuditRequest(rawRequest);
    const fixtureMode = this.hooks.fixtureMode === true || Boolean(this.hooks.fixtureSamples);

    const requestUrl = request.targetUrl;
    let hostname: string;
    let displayUrl: string;
    try {
      const parsed = parseTargetUrl(requestUrl, {
        allowedPorts: [80, 443],
        allowIpLiterals: false,
      });
      hostname = parsed.hostnameAscii;
      displayUrl = toPersistedDisplayUrl(parsed.normalizedHref);
    } catch (error) {
      if (isTargetSafetyError(error)) throw error;
      throw error;
    }

    const inputSnapshot: AuditInputSnapshot = {
      targetUrl: displayUrl,
      serviceName: request.serviceName,
      serviceDescription: request.serviceDescription,
      requestMethod: "GET",
      requestBodyPresent: false,
      jsonSchemaPresent: false,
      expectedStatusCode: request.expectedStatusCode,
      expectedContentType: request.expectedContentType,
      auditMode: "passive_public",
      source: request.source,
      fixtureKind: fixtureMode ? "development_sample" : undefined,
    };

    const fingerprint = hashRequestFingerprint(
      JSON.stringify({
        v: 2,
        url: canonicalRequestUrlForFingerprint(requestUrl),
        mode: "passive_public",
        source: request.source,
        fixture: fixtureMode,
      }),
    );

    const { target } = await this.targets.createOrGet({
      normalizedUrl: displayUrl,
      hostname,
    });

    const createInput = {
      targetId: target.id,
      source: request.source,
      auditMode: "passive_public" as const,
      requestFingerprint: fingerprint,
      inputSnapshot,
      scoreVersion: SCORE_VERSION,
      engineVersion: ENGINE_VERSION,
      idempotencyKey: request.idempotencyKey,
    };

    const { audit, created } = request.idempotencyKey
      ? await this.audits.createIdempotently({
          ...createInput,
          idempotencyKey: request.idempotencyKey,
        })
      : { audit: await this.audits.create(createInput), created: true };

    return {
      auditId: audit.id,
      publicHandle: audit.publicHandle,
      created,
      status: audit.status,
      requestUrl,
      displayUrl,
      hostname,
      source: request.source,
      startedAt: audit.startedAt,
      completedAt: audit.completedAt,
      inProgress: audit.status === "pending" || audit.status === "running",
    };
  }

  /**
   * Execute sampling + scoring for an existing pending audit.
   * Does not hold a DB transaction across network I/O.
   *
   * Stale `running` recovery (documented Phase 6 policy):
   * When `staleRunningMs` is set and the audit has been `running` longer than that
   * window (based on startedAt/updatedAt), a reclaiming worker may fail the row
   * to a safe terminal `failed` state with errorCode STALE_RUNNING_RECOVERED so
   * it is not stuck forever. Active (non-stale) running audits are not re-sampled.
   */
  async executePrepared(params: {
    auditId: string;
    requestUrl: string;
    displayUrl: string;
    hostname: string;
    source: DeterministicAuditRequest["source"];
    requestId?: string;
    expectedStatusCode?: number;
    expectedContentType?: string;
    serviceName?: string;
    serviceDescription?: string;
    /** If set, stale running audits older than this may be terminalized safely. */
    staleRunningMs?: number;
  }): Promise<DeterministicAuditResult> {
    const startedAt = this.now();
    const fixtureMode = this.hooks.fixtureMode === true || Boolean(this.hooks.fixtureSamples);
    const audit = await this.audits.findById(params.auditId);
    if (!audit) {
      throw new DomainError(DomainErrorCode.AUDIT_NOT_FOUND, "Audit not found", {
        auditId: params.auditId,
      });
    }

    if (audit.status !== "pending" && audit.status !== "running") {
      return this.loadResult(audit.id, params.displayUrl, params.hostname);
    }

    // Another worker already claimed execution — do not re-sample unless stale.
    if (audit.status === "running") {
      if (params.staleRunningMs != null && params.staleRunningMs > 0) {
        const anchor = audit.startedAt ?? audit.updatedAt ?? audit.createdAt;
        const ageMs = startedAt.getTime() - new Date(anchor).getTime();
        if (Number.isFinite(ageMs) && ageMs >= params.staleRunningMs) {
          // Safe terminal recovery — never re-run sampling on ambiguous partial work.
          try {
            await this.audits.markFailed(audit.id, {
              status: "failed",
              errorCode: "STALE_RUNNING_RECOVERED",
            });
          } catch {
            // race: another worker finished — load result below
          }
          return this.loadResult(audit.id, params.displayUrl, params.hostname);
        }
      }
      return this.loadInProgressResult(audit.id, params.displayUrl, params.hostname);
    }

    let protocol: "http:" | "https:" = "https:";
    try {
      protocol = new URL(params.requestUrl).protocol === "http:" ? "http:" : "https:";
    } catch {
      protocol = "https:";
    }

    const inputSnapshot: AuditInputSnapshot = {
      targetUrl: params.displayUrl,
      serviceName: params.serviceName,
      serviceDescription: params.serviceDescription,
      requestMethod: "GET",
      requestBodyPresent: false,
      jsonSchemaPresent: false,
      expectedStatusCode: params.expectedStatusCode,
      expectedContentType: params.expectedContentType,
      auditMode: "passive_public",
      source: params.source,
      fixtureKind: fixtureMode ? "development_sample" : undefined,
    };

    let samples: SampleResult[] = [];
    const notes: string[] = [];

    try {
      if (!fixtureMode) {
        const guard = createTargetSafetyGuard();
        try {
          await guard.validate(params.requestUrl);
        } catch (error) {
          if (isTargetSafetyError(error)) {
            return this.terminateFromPending(audit.id, error, {
              startedAt,
              displayUrl: params.displayUrl,
              hostname: params.hostname,
              source: params.source,
            });
          }
          throw error;
        }
      }

      // Atomic claim so two workers cannot both sample the same pending audit.
      const claimed = await this.audits.tryMarkRunning(audit.id);
      if (!claimed) {
        const again = await this.audits.findById(audit.id);
        if (!again) {
          throw new DomainError(DomainErrorCode.AUDIT_NOT_FOUND, "Audit not found", {
            auditId: params.auditId,
          });
        }
        if (again.status !== "pending" && again.status !== "running") {
          return this.loadResult(again.id, params.displayUrl, params.hostname);
        }
        return this.loadInProgressResult(again.id, params.displayUrl, params.hostname);
      }

      if (fixtureMode && this.hooks.fixtureSamples) {
        samples = this.hooks.fixtureSamples;
      } else {
        const executor =
          this.hooks.sampleExecutor ?? createLiveSampleExecutor(createSafeHttpClient());

        const primaryPlan = buildSamplePlan({ primaryUrl: params.requestUrl, maxSamples: 1 });
        const first = await executor(primaryPlan[0]!);
        samples.push(first);

        const hints = first.inspection?.descriptorHints;
        const origin = new URL(params.requestUrl).origin;
        const discovery = resolveDiscoveryCandidates(origin, hints);
        const restPlan = buildSamplePlan({
          primaryUrl: params.requestUrl,
          discoveryUrls: discovery,
          maxSamples: 3,
        }).filter((s) => s.sampleIndex > 0);

        for (const step of restPlan) {
          samples.push(await executor(step));
        }
      }

      const checkCtx: EngineAuditContext = {
        auditId: audit.id,
        requestId: params.requestId,
        fixtureMode,
        targetUrl: params.requestUrl,
        hostname: params.hostname,
        normalizedUrl: params.displayUrl,
        protocol,
        samples,
      };

      const findings: FindingDomain[] = [];
      for (const check of listDeterministicChecks()) {
        try {
          const result = await check.run(checkCtx);
          findings.push(...result.findings);
          if (result.notes) notes.push(...result.notes);
        } catch (error) {
          if (check.optional) {
            notes.push(
              `Optional check ${check.id} failed: ${error instanceof Error ? error.name : "error"}`,
            );
            continue;
          }
          throw error;
        }
      }

      const sortedFindings = sortFindingsDeterministically(findings);
      const unreachable = !samples.some((s) => s.ok && s.statusCode != null);
      const scored = scoreAudit({ findings: sortedFindings, unreachable });

      const limitations = mergeLimitations(
        buildBaseLimitations({ sampleCount: samples.length, fixtureMode }),
        notes,
      );

      const totals = samples
        .filter((s) => s.ok && s.totalMs != null)
        .map((s) => s.totalMs as number);
      const medianTotalMs = estimateMedian(totals);
      const p95TotalMs = estimateP95(totals);
      const completedAt = this.now();

      const endpointOutcomeFields = buildEndpointOutcomeFromSamples({
        samples,
        findings: sortedFindings,
        overallScore: scored.overallScore,
      });

      const snapshot = buildReportSnapshot({
        auditId: audit.id,
        generatedAt: completedAt.toISOString(),
        overallScore: scored.overallScore,
        grade: scored.grade,
        scoreBreakdown: scored.scoreBreakdown,
        hostname: params.hostname,
        displayUrl: params.displayUrl,
        inputSnapshot,
        findings: sortedFindings,
        limitations,
        sampleCount: samples.length,
        medianTotalMs,
        p95TotalMs,
        fixtureKind: fixtureMode ? "development_sample" : undefined,
        endpointOutcomeFields,
      });

      await this.persistCompletionAtomically(
        audit.id,
        audit.publicHandle,
        samples,
        sortedFindings,
        scored,
        limitations,
        snapshot,
      );

      return {
        auditId: audit.id,
        publicHandle: audit.publicHandle,
        target: { normalizedUrl: params.displayUrl, hostname: params.hostname },
        status: "completed",
        overallScore: scored.overallScore,
        grade: scored.grade,
        scoreVersion: SCORE_VERSION,
        engineVersion: ENGINE_VERSION,
        scoreBreakdown: scored.scoreBreakdown,
        findings: sortedFindings,
        limitations,
        runs: samples.map(sampleToRunMetadata),
        startedAt: (audit.startedAt ?? startedAt.toISOString()) as string,
        completedAt: completedAt.toISOString(),
        mode: "passive_public",
        source: params.source,
        errorCode: null,
        inProgress: false,
      };
    } catch (error) {
      return this.failAudit(audit.id, error, {
        startedAt,
        displayUrl: params.displayUrl,
        hostname: params.hostname,
        source: params.source,
        samples,
      });
    }
  }

  async run(rawRequest: DeterministicAuditRequest): Promise<DeterministicAuditResult> {
    const request = parseProductionAuditRequest(rawRequest);
    const prepared = await this.prepare(request);

    // Concurrent / duplicate idempotency: never re-sample
    if (!prepared.created) {
      if (prepared.status === "pending" || prepared.status === "running") {
        return this.loadInProgressResult(prepared.auditId, prepared.displayUrl, prepared.hostname);
      }
      return this.loadResult(prepared.auditId, prepared.displayUrl, prepared.hostname);
    }

    return this.executePrepared({
      auditId: prepared.auditId,
      requestUrl: prepared.requestUrl,
      displayUrl: prepared.displayUrl,
      hostname: prepared.hostname,
      source: prepared.source,
      requestId: request.requestId,
      expectedStatusCode: request.expectedStatusCode,
      expectedContentType: request.expectedContentType,
      serviceName: request.serviceName,
      serviceDescription: request.serviceDescription,
    });
  }

  private async persistCompletionAtomically(
    auditId: string,
    publicHandle: string,
    samples: SampleResult[],
    sortedFindings: FindingDomain[],
    scored: ReturnType<typeof scoreAudit>,
    limitations: string[],
    snapshot: ReportJsonSnapshot,
  ): Promise<void> {
    await this.deps.db.transaction(async (tx) => {
      const runRepo = new AuditRunRepository(tx);
      const findingRepo = new FindingRepository(tx);
      const auditRepo = new AuditRepository(tx, this.deps.hashSecret);

      await runRepo.insertMany(
        samples.map((s) => ({
          auditId,
          sampleIndex: s.sampleIndex,
          statusCode: s.statusCode,
          contentType: s.contentType,
          responseBytes: s.responseBytes,
          dnsMs: s.dnsMs,
          totalMs: s.totalMs,
          responseShape: sampleToRunMetadata(s).responseShape ?? undefined,
          redirectChain: s.redirectChain.length
            ? s.redirectChain.map((h) => ({
                url: toPersistedDisplayUrl(h.url),
                statusCode: h.statusCode,
              }))
            : undefined,
          errorCode: s.errorCode,
        })),
      );

      await findingRepo.insertMany(
        sortedFindings.map((f) => ({
          ...f,
          auditId,
        })),
      );

      await auditRepo.markCompleted(auditId, {
        overallScore: scored.overallScore,
        grade: scored.grade,
        scoreVersion: SCORE_VERSION,
        engineVersion: ENGINE_VERSION,
        scoreBreakdown: scored.scoreBreakdown,
        limitations,
      });

      // Align report publicSlug with audit publicHandle for a single share token
      await this.reports.finalizeReport(auditId, snapshot, {
        visibility: "unlisted",
        emitUsageEvent: true,
        publicSlug: publicHandle,
        tx,
      });
    });
  }

  private async terminateFromPending(
    auditId: string,
    error: TargetSafetyError,
    meta: {
      startedAt: Date;
      displayUrl: string;
      hostname: string;
      source: DeterministicAuditRequest["source"];
    },
  ): Promise<DeterministicAuditResult> {
    const mapped = mapTargetSafetyToTerminal(error);
    const completedAt = this.now();
    const publicHandle =
      (await this.audits.findById(auditId))?.publicHandle ?? "unknown-handle-missing";

    if (mapped.status === "timed_out") {
      await this.audits.markRunning(auditId);
      await this.audits.markFailed(auditId, { status: "timed_out", errorCode: mapped.code });
      return {
        auditId,
        publicHandle,
        target: { normalizedUrl: meta.displayUrl, hostname: meta.hostname },
        status: "timed_out",
        overallScore: null,
        grade: null,
        scoreVersion: SCORE_VERSION,
        engineVersion: ENGINE_VERSION,
        scoreBreakdown: null,
        findings: [],
        limitations: mergeLimitations(buildBaseLimitations({ sampleCount: 0 }), [mapped.message]),
        runs: [],
        startedAt: meta.startedAt.toISOString(),
        completedAt: completedAt.toISOString(),
        mode: "passive_public",
        source: meta.source,
        errorCode: mapped.code,
        inProgress: false,
      };
    }

    const terminal: "rejected" | "failed" = mapped.status === "failed" ? "failed" : "rejected";
    if (terminal === "rejected") {
      await this.audits.markFailed(auditId, { status: "rejected", errorCode: mapped.code });
    } else {
      await this.audits.markRunning(auditId);
      await this.audits.markFailed(auditId, { status: "failed", errorCode: mapped.code });
    }

    return {
      auditId,
      publicHandle,
      target: { normalizedUrl: meta.displayUrl, hostname: meta.hostname },
      status: terminal,
      overallScore: null,
      grade: null,
      scoreVersion: SCORE_VERSION,
      engineVersion: ENGINE_VERSION,
      scoreBreakdown: null,
      findings: [],
      limitations: mergeLimitations(buildBaseLimitations({ sampleCount: 0 }), [mapped.message]),
      runs: [],
      startedAt: meta.startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      mode: "passive_public",
      source: meta.source,
      errorCode: mapped.code,
      inProgress: false,
    };
  }

  private async failAudit(
    auditId: string,
    error: unknown,
    meta: {
      startedAt: Date;
      displayUrl: string;
      hostname: string;
      source: DeterministicAuditRequest["source"];
      samples: SampleResult[];
    },
  ): Promise<DeterministicAuditResult> {
    let status: "failed" | "rejected" | "timed_out" = "failed";
    let code = "AUDIT_FAILED";
    let message = "Deterministic audit failed";

    if (error instanceof TargetSafetyError) {
      const mapped = mapTargetSafetyToTerminal(error);
      status = mapped.status;
      code = mapped.code;
      message = mapped.message;
    } else if (error instanceof DomainError) {
      code = error.code;
      message = error.message;
      if (error.code === DomainErrorCode.INVALID_STATE_TRANSITION) {
        return this.loadResult(auditId, meta.displayUrl, meta.hostname);
      }
    }

    try {
      const current = await this.audits.findById(auditId);
      if (current && (current.status === "running" || current.status === "pending")) {
        if (current.status === "pending" && status === "rejected") {
          await this.audits.markFailed(auditId, { status: "rejected", errorCode: code });
        } else if (current.status === "pending" && status === "timed_out") {
          await this.audits.markRunning(auditId);
          await this.audits.markFailed(auditId, { status: "timed_out", errorCode: code });
        } else if (current.status === "pending") {
          await this.audits.markRunning(auditId);
          await this.audits.markFailed(auditId, {
            status: status === "rejected" ? "failed" : status,
            errorCode: code,
          });
        } else {
          const runningTerminal =
            status === "rejected" ? "failed" : status === "timed_out" ? "timed_out" : "failed";
          await this.audits.markFailed(auditId, { status: runningTerminal, errorCode: code });
          status = runningTerminal;
        }
      }
    } catch {
      // best effort
    }

    const completedAt = this.now();
    const publicHandle =
      (await this.audits.findById(auditId))?.publicHandle ?? "unknown-handle-missing";
    return {
      auditId,
      publicHandle,
      target: { normalizedUrl: meta.displayUrl, hostname: meta.hostname },
      status,
      overallScore: null,
      grade: null,
      scoreVersion: SCORE_VERSION,
      engineVersion: ENGINE_VERSION,
      scoreBreakdown: null,
      findings: [],
      limitations: mergeLimitations(buildBaseLimitations({ sampleCount: meta.samples.length }), [
        message,
      ]),
      runs: meta.samples.map(sampleToRunMetadata),
      startedAt: meta.startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      mode: "passive_public",
      source: meta.source,
      errorCode: code,
      inProgress: false,
    };
  }

  private async loadInProgressResult(
    auditId: string,
    displayUrl: string,
    hostname: string,
  ): Promise<DeterministicAuditResult> {
    const audit = await this.audits.findById(auditId);
    if (!audit) {
      throw new DomainError(DomainErrorCode.AUDIT_NOT_FOUND, "Audit not found", { auditId });
    }
    return {
      auditId,
      publicHandle: audit.publicHandle,
      target: { normalizedUrl: displayUrl, hostname },
      status: audit.status,
      overallScore: null,
      grade: null,
      scoreVersion: audit.scoreVersion ?? SCORE_VERSION,
      engineVersion: audit.engineVersion ?? ENGINE_VERSION,
      scoreBreakdown: null,
      findings: [],
      limitations: mergeLimitations(buildBaseLimitations({ sampleCount: 0 }), [
        "Audit already in progress for this idempotency key; sampling was not repeated.",
      ]),
      runs: [],
      startedAt: audit.startedAt ?? audit.createdAt,
      completedAt: null,
      mode: audit.auditMode,
      source: audit.source,
      errorCode: null,
      inProgress: true,
    };
  }

  private async loadResult(
    auditId: string,
    displayUrl: string,
    hostname: string,
  ): Promise<DeterministicAuditResult> {
    const audit = await this.audits.findById(auditId);
    if (!audit) {
      throw new DomainError(DomainErrorCode.AUDIT_NOT_FOUND, "Audit not found", { auditId });
    }
    const findings = await this.findings.findByAuditId(auditId);
    const runs = await this.runs.findByAuditId(auditId);
    return {
      auditId,
      publicHandle: audit.publicHandle,
      target: { normalizedUrl: displayUrl, hostname },
      status: audit.status,
      overallScore: audit.overallScore,
      grade: audit.grade,
      scoreVersion: audit.scoreVersion ?? SCORE_VERSION,
      engineVersion: audit.engineVersion ?? ENGINE_VERSION,
      scoreBreakdown: audit.scoreBreakdown,
      findings: findings.map(
        ({
          findingKey,
          checkId,
          severity,
          category,
          title,
          summary,
          evidence,
          remediation,
          penalty,
          confidence,
          source,
          references,
        }) => ({
          findingKey,
          checkId,
          severity,
          category,
          title,
          summary,
          evidence,
          remediation,
          penalty,
          confidence,
          source,
          references,
        }),
      ),
      limitations: audit.limitations,
      runs: runs.map((r) => ({
        sampleIndex: r.sampleIndex,
        statusCode: r.statusCode,
        contentType: r.contentType,
        responseBytes: r.responseBytes,
        dnsMs: r.dnsMs,
        totalMs: r.totalMs,
        errorCode: r.errorCode,
        responseShape:
          (r.responseShape as DeterministicAuditResult["runs"][0]["responseShape"]) ?? null,
      })),
      startedAt: audit.startedAt ?? audit.createdAt,
      completedAt: audit.completedAt,
      mode: audit.auditMode,
      source: audit.source,
      errorCode: audit.errorCode,
      inProgress: audit.status === "pending" || audit.status === "running",
    };
  }
}

/**
 * @internal Fixture/test factory. Not re-exported from package root index.
 */
export function createOrchestratorWithInternalHooks(
  deps: AuditOrchestratorDeps,
  hooks: AuditOrchestratorInternalHooks,
): AuditOrchestrator {
  return new AuditOrchestrator({ db: deps.db, hashSecret: deps.hashSecret, now: deps.now }, hooks);
}
