/**
 * Free A2MCP marketplace audit service — POST /asp/v1/okx-audit.
 *
 * Synchronous product surface over the existing async audit pipeline:
 * create (all existing validation / SSRF / denylist / quota reused via
 * PublicAuditApplicationService.createAudit) → bounded completion wait against
 * persistence → compose a marketplace response from the public report view.
 *
 * Deterministic result is authoritative: audits reach `completed` after the
 * deterministic phase; optional AI enrichment runs afterwards and never blocks
 * this response. AI output is attached only when it is already available.
 *
 * Never exposes internal audit UUIDs, payment data, operator tokens, prompts,
 * or infrastructure details — only the opaque public handle / report URL.
 */

import { z } from "zod";
import type {
  PublicAuditStatusView,
  PublicReportView,
  PublicAiView,
  PublicEndpointOutcomeViewSchema,
  PublicFinding,
} from "@agentlint/shared";
import type { Logger } from "../logger.js";
import { HttpError } from "../middleware/error-handler.js";
import type {
  CreateAuditAcceptedResponse,
  CreateAuditRequestContext,
} from "./public-audit-application.js";

/** Marketplace request body — targetUrl only; unknown keys rejected (fail-closed). */
export const okxAuditBodySchema = z
  .object({
    targetUrl: z.string().min(1).max(2048),
  })
  .strict();

/** Default poll interval against persistence while waiting for completion. */
export const OKX_DEFAULT_POLL_INTERVAL_MS = 500;

/** Bounds for the server-side completion wait. */
export const OKX_MIN_COMPLETION_WAIT_MS = 10_000;
export const OKX_MAX_COMPLETION_WAIT_MS = 90_000;

/**
 * Derive the completion wait from the existing deterministic audit budget
 * (AUDIT_MAX_TOTAL_MS, default 25s) plus queue pickup + persistence margin.
 * No new environment variable — reuses existing timeout configuration.
 */
export function resolveOkxCompletionWaitMs(env: NodeJS.ProcessEnv = process.env): number {
  const auditBudget = Number(env.AUDIT_MAX_TOTAL_MS ?? 25_000) || 25_000;
  const wait = auditBudget + 10_000;
  return Math.min(OKX_MAX_COMPLETION_WAIT_MS, Math.max(OKX_MIN_COMPLETION_WAIT_MS, wait));
}

export type OkxAuditSuccessResponse = {
  status: "completed";
  service: "AgentLint";
  target: {
    url: string;
    hostname: string;
  };
  result: {
    publicHandle: string;
    score: number;
    grade: string;
    scoreLabel?: string;
    scoreMeaning?: string;
    deterministic: true;
    readinessVerdict: string | null;
    /** Safe endpoint outcome view (includes final/initial HTTP status + redirect count). */
    endpointOutcome: PublicEndpointOutcomeViewSchema | null;
    scoreBreakdown: NonNullable<PublicReportView["score"]>["breakdown"];
    findings: PublicFinding[];
    limitations: string[];
    samplingSummary: PublicReportView["samplingSummary"];
    engineVersion: string;
    scoreVersion: string;
    generatedAt: string | null;
    reportUrl: string;
  };
  /** Advisory only, never a score source; present only when already available. */
  ai: PublicAiView | null;
  meta: { requestId: string };
};

type StatusReader = {
  getByPublicHandle(publicHandle: string): Promise<PublicAuditStatusView>;
};

type ReportReader = {
  getByPublicHandle(publicHandle: string): Promise<PublicReportView>;
};

export type OkxFreeAuditServiceDeps = {
  /**
   * Bound PublicAuditApplicationService.createAudit — single audit entry point.
   * Reuses URL policy, target-guard parse, denylist, intake gate, and the
   * shared fail-closed create rate limits (deliberately shared with the web
   * surface so one IP cannot double its audit quota across surfaces).
   */
  createAudit: (ctx: CreateAuditRequestContext) => Promise<{
    statusCode: number;
    body: CreateAuditAcceptedResponse;
    auditId: string;
  }>;
  /** Direct persistence readers — internal waiting never consumes caller read limits. */
  statusReader: StatusReader;
  reportReader: ReportReader;
  webBaseUrl: string;
  logger: Logger;
  /** Defaults to resolveOkxCompletionWaitMs(process.env); tests may shorten. */
  completionWaitMs?: number;
  pollIntervalMs?: number;
  /** Injectable for deterministic tests. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class OkxFreeAuditService {
  private readonly completionWaitMs: number;
  private readonly pollIntervalMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(private readonly deps: OkxFreeAuditServiceDeps) {
    this.completionWaitMs = deps.completionWaitMs ?? resolveOkxCompletionWaitMs();
    this.pollIntervalMs = deps.pollIntervalMs ?? OKX_DEFAULT_POLL_INTERVAL_MS;
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? Date.now;
  }

  async runAudit(ctx: CreateAuditRequestContext): Promise<OkxAuditSuccessResponse> {
    // Marketplace body is stricter than the web schema: targetUrl only.
    const parsed = okxAuditBodySchema.safeParse(ctx.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_REQUEST", "Request body must be { \"targetUrl\": string }.", {
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }

    // All existing validation / SSRF / denylist / quota / queue behavior applies.
    // No Idempotency-Key required: each marketplace request is a fresh audit.
    const created = await this.deps.createAudit({
      body: { targetUrl: parsed.data.targetUrl },
      requestId: ctx.requestId,
      req: ctx.req,
    });

    const publicHandle = created.body.data.publicHandle;
    return this.waitForDeterministicResult(publicHandle, ctx.requestId);
  }

  private async waitForDeterministicResult(
    publicHandle: string,
    requestId: string,
  ): Promise<OkxAuditSuccessResponse> {
    const deadline = this.now() + this.completionWaitMs;

    for (;;) {
      let view: PublicAuditStatusView | null = null;
      try {
        view = await this.deps.statusReader.getByPublicHandle(publicHandle);
      } catch {
        // Transient read failure — retry until the deadline; never leak internals.
        view = null;
      }

      if (view) {
        if (view.status === "completed" && view.reportReady) {
          const report = await this.deps.reportReader.getByPublicHandle(publicHandle);
          return this.composeSuccess(report, requestId);
        }
        if (view.status === "rejected") {
          // Safety policy rejected the target during execution (e.g. blocked hostname).
          throw new HttpError(
            403,
            "TARGET_BLOCKED",
            "The target cannot be audited under safety policy.",
            safeReason(view.errorCode),
          );
        }
        if (view.status === "failed" || view.status === "timed_out") {
          throw new HttpError(
            502,
            "AUDIT_FAILED",
            "The audit could not be completed for this target.",
            safeReason(view.errorCode),
          );
        }
        // "completed" without reportReady is a finalize race — keep polling.
      }

      if (this.now() >= deadline) {
        this.deps.logger.info(
          { requestId, event: "okx_audit_wait_timeout" },
          "Free A2MCP audit did not complete within the wait window",
        );
        throw new HttpError(
          504,
          "AUDIT_TIMEOUT",
          "The audit did not complete within the allowed time. Please retry shortly.",
        );
      }

      await this.sleep(this.pollIntervalMs);
    }
  }

  private composeSuccess(
    report: PublicReportView,
    requestId: string,
  ): OkxAuditSuccessResponse {
    if (!report.score) {
      // Defensive: completed report without a deterministic score is a contract violation.
      throw new HttpError(
        502,
        "AUDIT_FAILED",
        "The audit could not be completed for this target.",
      );
    }

    return {
      status: "completed",
      service: "AgentLint",
      target: {
        url: report.target.displayUrl,
        hostname: report.target.hostname,
      },
      result: {
        publicHandle: report.publicHandle,
        score: report.score.overall,
        grade: report.score.grade,
        scoreLabel: report.score.scoreLabel,
        scoreMeaning: report.score.scoreMeaning,
        deterministic: true,
        readinessVerdict: report.endpointOutcome?.readinessVerdict ?? null,
        endpointOutcome: report.endpointOutcome ?? null,
        scoreBreakdown: report.score.breakdown,
        findings: report.findings,
        limitations: report.limitations,
        samplingSummary: report.samplingSummary,
        engineVersion: report.score.engineVersion,
        scoreVersion: report.score.scoreVersion,
        generatedAt: report.generatedAt ?? null,
        reportUrl: `${this.deps.webBaseUrl}/reports/${report.publicHandle}`,
      },
      // Advisory only when already completed — AI never blocks or fails this response.
      ai: report.ai.status === "completed" ? report.ai : null,
      meta: { requestId },
    };
  }
}

/** Only short stored error codes (never raw upstream bodies or stack material). */
function safeReason(errorCode: string | null | undefined): { reason: string } | null {
  if (typeof errorCode === "string" && errorCode && /^[A-Z0-9_]{1,64}$/.test(errorCode)) {
    return { reason: errorCode };
  }
  return null;
}
