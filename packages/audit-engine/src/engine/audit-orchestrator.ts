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
import { ENGINE_VERSION, SCORE_VERSION } from "./versions.js";
import {
  deterministicAuditRequestSchema,
  type DeterministicAuditRequest,
  type DeterministicAuditResult,
} from "./audit-result.js";
import { mapTargetSafetyToTerminal, isTargetSafetyError } from "./errors.js";
import type { EngineAuditContext } from "./audit-context.js";
import { getFixtureSamples } from "../fixtures/deterministic-fixtures.js";

export type AuditOrchestratorDeps = {
  db: DatabaseClient;
  hashSecret: string;
  /** Override only for offline fixtures — production uses createSafeHttpClient. */
  sampleExecutor?: SampleExecutor;
  now?: () => Date;
};

export class AuditOrchestrator {
  private readonly audits: AuditRepository;
  private readonly targets: AuditTargetRepository;
  private readonly runs: AuditRunRepository;
  private readonly findings: FindingRepository;
  private readonly reports: ReportPersistenceService;
  private readonly now: () => Date;

  constructor(private readonly deps: AuditOrchestratorDeps) {
    this.audits = new AuditRepository(deps.db.db, deps.hashSecret);
    this.targets = new AuditTargetRepository(deps.db.db);
    this.runs = new AuditRunRepository(deps.db.db);
    this.findings = new FindingRepository(deps.db.db);
    this.reports = new ReportPersistenceService({
      client: deps.db,
      hashSecret: deps.hashSecret,
    });
    this.now = deps.now ?? (() => new Date());
  }

  async run(rawRequest: DeterministicAuditRequest): Promise<DeterministicAuditResult> {
    const request = deterministicAuditRequestSchema.parse(rawRequest);
    const startedAt = this.now();

    // Parse URL without DNS for target record (credentials rejected by parser)
    let hostname: string;
    let normalizedUrl: string;
    let protocol: "http:" | "https:";
    try {
      const parsed = parseTargetUrl(request.targetUrl, {
        allowedPorts: [80, 443],
        allowIpLiterals: false,
      });
      hostname = parsed.hostnameAscii;
      normalizedUrl = parsed.normalizedHref;
      protocol = parsed.protocol;
    } catch (error) {
      // Cannot create a valid target — throw domain-style rejection without audit row when URL unparsable
      if (isTargetSafetyError(error)) {
        throw error;
      }
      throw error;
    }

    const inputSnapshot: AuditInputSnapshot = {
      targetUrl: normalizedUrl,
      serviceName: request.serviceName,
      serviceDescription: request.serviceDescription,
      requestMethod: "GET",
      requestBodyPresent: false,
      jsonSchemaPresent: false,
      expectedStatusCode: request.expectedStatusCode,
      expectedContentType: request.expectedContentType,
      auditMode: "passive_public",
      source: request.source,
      fixtureKind: request.fixtureName ? "development_sample" : undefined,
    };

    const fingerprint = hashRequestFingerprint(
      JSON.stringify({
        v: 1,
        url: normalizedUrl,
        mode: "passive_public",
        source: request.source,
        fixture: request.fixtureName ?? null,
      }),
    );

    const { target } = await this.targets.createOrGet({
      normalizedUrl,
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

    // Idempotent hit that already finished — return stored result
    if (!created && audit.status !== "pending" && audit.status !== "running") {
      return this.loadResult(audit.id, normalizedUrl, hostname);
    }

    const fixtureMode = Boolean(request.fixtureName);
    let samples: SampleResult[] = [];
    const notes: string[] = [];

    try {
      // Pre-flight target safety (live only) while still pending → may reject without sampling
      if (!fixtureMode && audit.status === "pending") {
        const guard = createTargetSafetyGuard();
        try {
          await guard.validate(normalizedUrl);
        } catch (error) {
          if (isTargetSafetyError(error)) {
            const mapped = mapTargetSafetyToTerminal(error);
            // pending → rejected only (timed_out requires running); preserve timeout code on reject
            const terminalStatus =
              mapped.status === "timed_out" || mapped.status === "rejected"
                ? ("rejected" as const)
                : ("rejected" as const);
            await this.audits.markFailed(audit.id, {
              status: terminalStatus,
              errorCode: mapped.code,
            });
            const completedAt = this.now();
            return {
              auditId: audit.id,
              target: { normalizedUrl, hostname },
              status: terminalStatus,
              overallScore: null,
              grade: null,
              scoreVersion: SCORE_VERSION,
              engineVersion: ENGINE_VERSION,
              scoreBreakdown: null,
              findings: [],
              limitations: mergeLimitations(buildBaseLimitations({ sampleCount: 0 }), [
                mapped.message,
              ]),
              runs: [],
              startedAt: startedAt.toISOString(),
              completedAt: completedAt.toISOString(),
              mode: "passive_public",
              source: request.source,
              errorCode: mapped.code,
            };
          }
          throw error;
        }
      }

      if (audit.status === "pending") {
        await this.audits.markRunning(audit.id);
      }

      if (fixtureMode && request.fixtureName) {
        samples = getFixtureSamples(request.fixtureName, normalizedUrl);
      } else {
        // Live sampling ONLY via production SafeHttpClient
        const executor =
          this.deps.sampleExecutor ?? createLiveSampleExecutor(createSafeHttpClient());

        // First sample to gather discovery hints
        const primaryPlan = buildSamplePlan({ primaryUrl: normalizedUrl, maxSamples: 1 });
        const first = await executor(primaryPlan[0]!);
        samples.push(first);

        const hints = first.inspection?.descriptorHints;
        const origin = new URL(normalizedUrl).origin;
        const discovery = resolveDiscoveryCandidates(origin, hints);
        const restPlan = buildSamplePlan({
          primaryUrl: normalizedUrl,
          discoveryUrls: discovery,
          maxSamples: 3,
        }).filter((s) => s.sampleIndex > 0);

        for (const step of restPlan) {
          samples.push(await executor(step));
        }
      }

      const checkCtx: EngineAuditContext = {
        auditId: audit.id,
        requestId: request.requestId,
        fixtureMode,
        targetUrl: request.targetUrl,
        hostname,
        normalizedUrl,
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

      // Persist runs + findings + complete in a DB transaction WITHOUT outbound HTTP
      await this.deps.db.transaction(async (tx) => {
        const runRepo = new AuditRunRepository(tx);
        const findingRepo = new FindingRepository(tx);
        const auditRepo = new AuditRepository(tx, this.deps.hashSecret);

        await runRepo.insertMany(
          samples.map((s) => ({
            auditId: audit.id,
            sampleIndex: s.sampleIndex,
            statusCode: s.statusCode,
            contentType: s.contentType,
            responseBytes: s.responseBytes,
            dnsMs: s.dnsMs,
            totalMs: s.totalMs,
            responseShape: sampleToRunMetadata(s).responseShape ?? undefined,
            redirectChain: s.redirectChain.length
              ? s.redirectChain.map((h) => ({
                  url: h.url,
                  statusCode: h.statusCode,
                }))
              : undefined,
            errorCode: s.errorCode,
          })),
        );

        await findingRepo.insertMany(
          sortedFindings.map((f) => ({
            ...f,
            auditId: audit.id,
          })),
        );

        await auditRepo.markCompleted(audit.id, {
          overallScore: scored.overallScore,
          grade: scored.grade,
          scoreVersion: SCORE_VERSION,
          engineVersion: ENGINE_VERSION,
          scoreBreakdown: scored.scoreBreakdown,
          limitations,
        });
      });

      const completedAt = this.now();
      const snapshot = buildReportSnapshot({
        auditId: audit.id,
        generatedAt: completedAt.toISOString(),
        overallScore: scored.overallScore,
        grade: scored.grade,
        scoreBreakdown: scored.scoreBreakdown,
        hostname,
        displayUrl: normalizedUrl,
        inputSnapshot,
        findings: sortedFindings,
        limitations,
        sampleCount: samples.length,
        medianTotalMs,
        p95TotalMs,
        fixtureKind: fixtureMode ? "development_sample" : undefined,
      });

      await this.reports.finalizeReport(audit.id, snapshot, {
        visibility: "unlisted",
        emitUsageEvent: true,
      });

      return {
        auditId: audit.id,
        target: { normalizedUrl, hostname },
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
        source: request.source,
        errorCode: null,
      };
    } catch (error) {
      return this.failAudit(audit.id, error, {
        startedAt,
        normalizedUrl,
        hostname,
        source: request.source,
        samples,
      });
    }
  }

  private async failAudit(
    auditId: string,
    error: unknown,
    meta: {
      startedAt: Date;
      normalizedUrl: string;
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
        // already terminal
        return this.loadResult(auditId, meta.normalizedUrl, meta.hostname);
      }
    }

    try {
      const current = await this.audits.findById(auditId);
      if (current && (current.status === "running" || current.status === "pending")) {
        if (current.status === "pending" && status === "rejected") {
          await this.audits.markFailed(auditId, { status: "rejected", errorCode: code });
        } else if (current.status === "pending") {
          await this.audits.markRunning(auditId);
          await this.audits.markFailed(auditId, { status, errorCode: code });
        } else {
          await this.audits.markFailed(auditId, { status, errorCode: code });
        }
      }
    } catch {
      // best effort
    }

    const completedAt = this.now();
    return {
      auditId,
      target: { normalizedUrl: meta.normalizedUrl, hostname: meta.hostname },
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
    };
  }

  private async loadResult(
    auditId: string,
    normalizedUrl: string,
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
      target: { normalizedUrl, hostname },
      status: audit.status as DeterministicAuditResult["status"],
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
      completedAt: audit.completedAt ?? audit.updatedAt,
      mode: audit.auditMode,
      source: audit.source,
      errorCode: audit.errorCode,
    };
  }
}
