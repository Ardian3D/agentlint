/**
 * Production public audit application service.
 * Only entry for POST /api/v1/audits — never accepts fixtures, report snapshots,
 * custom executors, private-target flags, or AI output.
 */

import { z } from "zod";
import { AuditOrchestrator, parseTargetUrl, TargetSafetyError } from "@agentlint/audit-engine";
import { AuditRepository, type DatabaseClient } from "@agentlint/database";
import {
  DomainError,
  DomainErrorCode,
  toPublicProductStatus,
  publicHandleLogPrefix,
} from "@agentlint/shared";
import type { Logger } from "../logger.js";
import type { AuditJobQueue } from "./audit-job-queue.js";
import type { AuditJobPayload } from "./audit-job-payload.js";
import {
  DEFAULT_RATE_LIMITS,
  RateLimiter,
  resolveClientIp,
  type RateLimitConstants,
  type RateLimitResult,
} from "./rate-limit.js";
import { PublicAuditStatusService } from "./public-audit-status.js";
import { PublicReportReadService } from "./public-report-read-model.js";
import { HttpError } from "../middleware/error-handler.js";
import { assertPublicAuditUrlPolicy } from "./public-url-policy.js";
import type { OperationsService } from "./operations/operations-service.js";

/** Strict public request body — unknown keys rejected. */
export const createPublicAuditBodySchema = z
  .object({
    targetUrl: z.string().min(1).max(2048),
    serviceName: z.string().max(200).optional(),
    serviceDescription: z.string().max(2000).optional(),
    reportVisibility: z.enum(["unlisted", "public"]).optional().default("unlisted"),
  })
  .strict();

export type CreatePublicAuditBody = z.infer<typeof createPublicAuditBodySchema>;

export type PublicAuditApplicationDeps = {
  db: DatabaseClient;
  hashSecret: string;
  logger: Logger;
  rateLimiter: RateLimiter;
  /** Fail-closed limiter for audit create only. */
  createRateLimiter: RateLimiter;
  jobQueue: AuditJobQueue;
  trustProxy: boolean;
  webBaseUrl: string;
  /** Defaults to DEFAULT_RATE_LIMITS; tests may inject higher limits. */
  rateLimits?: RateLimitConstants;
  /** Phase 8 operational controls (optional for legacy tests). */
  operations?: OperationsService;
  /**
   * When true (paid attach/recovery), skip free-intake kill switch.
   * Still enforces denylist, global/target quotas, and execution queue.
   */
  skipFreeIntakeGate?: boolean;
};

export type CreateAuditRequestContext = {
  body: unknown;
  idempotencyKey?: string;
  requestId: string;
  req: {
    ip?: string;
    socket?: { remoteAddress?: string };
    headers: Record<string, string | string[] | undefined>;
  };
};

export type CreateAuditAcceptedResponse = {
  data: {
    publicHandle: string;
    status: "processing" | "completed" | "failed" | "rejected" | "timed_out";
    auditStatus: string;
    target: { displayUrl: string; hostname: string };
    statusUrl: string;
    reportUrl: string;
    created: boolean;
  };
  meta: { requestId: string };
};

const FORBIDDEN_BODY_KEYS = [
  "fixtureName",
  "reportJson",
  "report_json",
  "reportSnapshot",
  "sampleExecutor",
  "allowPrivateTargets",
  "privateTarget",
  "aiOutput",
  "validatedOutput",
  "executiveSummary",
  "overallScore",
  "grade",
  "findings",
] as const;

const RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS = 30;

export class PublicAuditApplicationService {
  private readonly statusService: PublicAuditStatusService;
  private readonly reportService: PublicReportReadService;
  private readonly rateLimits: RateLimitConstants;

  constructor(private readonly deps: PublicAuditApplicationDeps) {
    this.statusService = new PublicAuditStatusService(deps.db, deps.hashSecret);
    this.reportService = new PublicReportReadService({
      db: deps.db,
      hashSecret: deps.hashSecret,
      log: (msg, fields) => deps.logger.info(fields ?? {}, msg),
    });
    this.rateLimits = deps.rateLimits ?? DEFAULT_RATE_LIMITS;
  }

  async createAudit(ctx: CreateAuditRequestContext): Promise<{
    statusCode: number;
    body: CreateAuditAcceptedResponse;
    /** Internal audit UUID — never place on public response wire. */
    auditId: string;
    rateLimit?: RateLimitResult;
  }> {
    // Reject forbidden injection keys before schema parse
    if (ctx.body && typeof ctx.body === "object" && !Array.isArray(ctx.body)) {
      for (const key of FORBIDDEN_BODY_KEYS) {
        if (key in (ctx.body as object)) {
          throw new HttpError(400, "INVALID_REQUEST", `Field '${key}' is not allowed.`);
        }
      }
    }

    const parsed = createPublicAuditBodySchema.safeParse(ctx.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_REQUEST", "Invalid audit request.", {
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }

    const body = parsed.data;

    // Phase 8: free intake kill switch (before prepare / DB / enqueue / target).
    // Paid attach/recovery sets skipFreeIntakeGate so settled payments are not abandoned.
    if (this.deps.operations && !this.deps.skipFreeIntakeGate) {
      const intake = await this.deps.operations.assertFreeIntakeAllowed();
      if (!intake.allowed) {
        const err = new HttpError(503, "INTAKE_PAUSED", intake.message, {
          retryAfterSeconds: intake.retryAfterSeconds,
        });
        (err as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds =
          intake.retryAfterSeconds;
        throw err;
      }
    }

    // Phase 6 MVP: fail-closed public URL query / credential / fragment policy (server authority).
    // Never echo raw URL or query into errors.
    const urlPolicy = assertPublicAuditUrlPolicy(body.targetUrl);
    if (!urlPolicy.ok) {
      throw new HttpError(400, urlPolicy.code, urlPolicy.message);
    }

    // Structural + target-guard parse (ports, scheme, IP literals) — still no raw query in logs.
    let hostname: string;
    try {
      const parsedUrl = parseTargetUrl(urlPolicy.sanitizedUrl, {
        allowedPorts: [80, 443],
        allowIpLiterals: false,
      });
      hostname = parsedUrl.hostnameAscii;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof TargetSafetyError) {
        throw mapTargetSafetyHttp(error);
      }
      throw new HttpError(400, "INVALID_TARGET_URL", "The target URL is invalid or unsupported.");
    }

    // Phase 8 denylist — before prepare / payment charge path (paid checks earlier too).
    if (this.deps.operations) {
      const deny = await this.deps.operations.checkTargetDenylist({
        hostname,
        origin: urlPolicy.sanitizedUrl,
      });
      if (deny.blocked) {
        this.deps.logger.info(
          {
            event: "denylist_block",
            requestId: ctx.requestId,
            reasonCode: deny.reasonCode,
          },
          "Target denylist blocked audit create",
        );
        throw new HttpError(
          403,
          "TARGET_NOT_AVAILABLE",
          "This target is not available for auditing.",
        );
      }
    }

    const clientIp = resolveClientIp(ctx.req, { trustProxy: this.deps.trustProxy });

    // Fail-closed create rate limits — do not prepare/enqueue/call target when Redis is down.
    const globalLimit = await this.deps.createRateLimiter.check(
      this.rateLimits.auditCreateGlobalPerMinute ?? {
        namespace: "rl:audit:create:global",
        limit: 60,
        windowSeconds: 60,
      },
      "global",
    );
    if (!globalLimit.allowed) {
      if (globalLimit.unavailable) {
        throw rateLimitUnavailableError(globalLimit);
      }
      throw rateLimitError(globalLimit);
    }

    const ipLimit = await this.deps.createRateLimiter.check(
      this.rateLimits.auditCreatePerIp,
      clientIp,
    );
    if (!ipLimit.allowed) {
      if (ipLimit.unavailable) {
        throw rateLimitUnavailableError(ipLimit);
      }
      throw rateLimitError(ipLimit);
    }

    const targetLimit = await this.deps.createRateLimiter.check(
      this.rateLimits.auditCreatePerTarget,
      hostname.toLowerCase(),
    );
    if (!targetLimit.allowed) {
      if (targetLimit.unavailable) {
        throw rateLimitUnavailableError(targetLimit);
      }
      throw rateLimitError(targetLimit);
    }

    const orchestrator = AuditOrchestrator.create({
      db: this.deps.db,
      hashSecret: this.deps.hashSecret,
    });

    let prepared;
    try {
      prepared = await orchestrator.prepare({
        // Use sanitized URL (no query/fragment) so nothing secret-bearing is persisted.
        targetUrl: urlPolicy.sanitizedUrl,
        source: "web",
        mode: "passive_public",
        idempotencyKey: ctx.idempotencyKey,
        requestId: ctx.requestId,
        serviceName: body.serviceName,
        serviceDescription: body.serviceDescription,
      });
    } catch (error) {
      if (error instanceof TargetSafetyError) {
        throw mapTargetSafetyHttp(error);
      }
      if (error instanceof DomainError) {
        if (error.code === DomainErrorCode.IDEMPOTENCY_CONFLICT) {
          throw new HttpError(409, "IDEMPOTENCY_CONFLICT", error.message);
        }
        throw new HttpError(400, "INVALID_REQUEST", "Could not create audit.");
      }
      if (error instanceof z.ZodError) {
        throw new HttpError(400, "INVALID_REQUEST", "Invalid audit request.");
      }
      if (error instanceof Error && /fixtureName/i.test(error.message)) {
        throw new HttpError(400, "INVALID_REQUEST", "fixtureName is not allowed.");
      }
      throw error;
    }

    this.deps.logger.info(
      {
        requestId: ctx.requestId,
        handlePrefix: publicHandleLogPrefix(prepared.publicHandle),
        created: prepared.created,
        status: prepared.status,
      },
      "Public audit accepted",
    );

    const productStatus = toPublicProductStatus(prepared.status);
    const statusUrl = `${this.deps.webBaseUrl}/audits/${prepared.publicHandle}`;
    const reportUrl = `${this.deps.webBaseUrl}/reports/${prepared.publicHandle}`;

    // Terminal already (idempotent replay of completed/rejected)
    if (
      prepared.status === "completed" ||
      prepared.status === "failed" ||
      prepared.status === "rejected" ||
      prepared.status === "timed_out"
    ) {
      return {
        statusCode: 200,
        body: {
          data: {
            publicHandle: prepared.publicHandle,
            status: productStatus,
            auditStatus: prepared.status,
            target: { displayUrl: prepared.displayUrl, hostname: prepared.hostname },
            statusUrl,
            reportUrl,
            created: false,
          },
          meta: { requestId: ctx.requestId },
        },
        auditId: prepared.auditId,
        rateLimit: ipLimit,
      };
    }

    // Enqueue execution for new or still-pending audits — durable acceptance required for 202.
    if (prepared.created || prepared.status === "pending") {
      const job: AuditJobPayload = {
        schemaVersion: "audit-job-v2",
        auditId: prepared.auditId,
        attempt: 0,
        enqueuedAt: new Date().toISOString(),
        requestId: ctx.requestId,
      };

      try {
        await this.deps.jobQueue.enqueue(job);
      } catch {
        // DB prepare succeeded but enqueue failed: recover via outbox or mark failed.
        // Never return 202 without durable job acceptance. Never leave permanent silent pending.
        this.deps.logger.warn(
          {
            requestId: ctx.requestId,
            handlePrefix: publicHandleLogPrefix(prepared.publicHandle),
          },
          "Audit enqueue failed; attempting outbox recovery",
        );

        let outboxOk = false;
        try {
          await this.deps.jobQueue.writeOutbox(job);
          outboxOk = true;
        } catch {
          // Outbox also failed — mark audit failed so it is not permanent pending.
          await markPreparedAuditFailed(
            this.deps.db,
            this.deps.hashSecret,
            prepared.auditId,
            "QUEUE_UNAVAILABLE",
          );
        }

        // Client receives safe 503 either way (outbox recovery will drain later if written).
        // Same Idempotency-Key reuses the same audit and does not create another row.
        void outboxOk;
        const err = new HttpError(
          503,
          "QUEUE_UNAVAILABLE",
          "Audit queue temporarily unavailable. Please retry shortly.",
          { retryAfterSeconds: RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS },
        );
        (err as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds =
          RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS;
        throw err;
      }
    }

    return {
      statusCode: 202,
      body: {
        data: {
          publicHandle: prepared.publicHandle,
          status: "processing",
          auditStatus: prepared.status,
          target: { displayUrl: prepared.displayUrl, hostname: prepared.hostname },
          statusUrl,
          reportUrl,
          created: prepared.created,
        },
        meta: { requestId: ctx.requestId },
      },
      auditId: prepared.auditId,
      rateLimit: ipLimit,
    };
  }

  async getStatus(publicHandle: string, req: CreateAuditRequestContext["req"]) {
    const clientIp = resolveClientIp(req, { trustProxy: this.deps.trustProxy });
    // Fail-open reads (documented): allow status when Redis limiter errors.
    const limit = await this.deps.rateLimiter.check(this.rateLimits.statusPoll, clientIp);
    if (!limit.allowed) throw rateLimitError(limit);

    try {
      return await this.statusService.getByPublicHandle(publicHandle);
    } catch (error) {
      if (error instanceof DomainError && error.code === DomainErrorCode.NOT_FOUND) {
        throw new HttpError(404, "NOT_FOUND", "Audit not found.");
      }
      throw error;
    }
  }

  async getReport(publicHandle: string, req: CreateAuditRequestContext["req"]) {
    const clientIp = resolveClientIp(req, { trustProxy: this.deps.trustProxy });
    // Fail-open reads (documented).
    const limit = await this.deps.rateLimiter.check(this.rateLimits.reportRead, clientIp);
    if (!limit.allowed) throw rateLimitError(limit);

    try {
      return await this.reportService.getByPublicHandle(publicHandle);
    } catch (error) {
      if (error instanceof DomainError && error.code === DomainErrorCode.NOT_FOUND) {
        throw new HttpError(404, "NOT_FOUND", "Report not found.");
      }
      throw error;
    }
  }
}

async function markPreparedAuditFailed(
  db: DatabaseClient,
  hashSecret: string,
  auditId: string,
  errorCode: string,
): Promise<void> {
  try {
    const audits = new AuditRepository(db.db, hashSecret);
    const audit = await audits.findById(auditId);
    if (!audit) return;
    if (
      audit.status === "completed" ||
      audit.status === "failed" ||
      audit.status === "rejected" ||
      audit.status === "timed_out"
    ) {
      return;
    }
    if (audit.status === "pending") {
      await audits.markFailed(auditId, { status: "rejected", errorCode });
      return;
    }
    await audits.markFailed(auditId, { status: "failed", errorCode });
  } catch {
    // best effort
  }
}

function mapTargetSafetyHttp(error: TargetSafetyError): HttpError {
  const code = error.code;
  if (
    code === "TARGET_RESOLVES_TO_PRIVATE_ADDRESS" ||
    code === "TARGET_HOST_NOT_ALLOWED" ||
    code === "TARGET_IP_LITERAL_NOT_ALLOWED"
  ) {
    return new HttpError(
      403,
      "TARGET_PRIVATE_NETWORK",
      "The target resolves to a private or reserved network address.",
    );
  }
  if (code === "TARGET_CREDENTIALS_NOT_ALLOWED") {
    return new HttpError(
      400,
      "PUBLIC_URL_CREDENTIALS_NOT_ALLOWED",
      "URLs with embedded credentials are not allowed.",
    );
  }
  if (
    code === "TARGET_URL_INVALID" ||
    code === "TARGET_SCHEME_NOT_ALLOWED" ||
    code === "TARGET_PORT_NOT_ALLOWED" ||
    code === "TARGET_METHOD_NOT_ALLOWED"
  ) {
    return new HttpError(400, "INVALID_TARGET_URL", "The target URL is invalid or unsupported.");
  }
  return new HttpError(403, "TARGET_BLOCKED", "The target cannot be audited under safety policy.");
}

function rateLimitError(result: RateLimitResult): HttpError {
  const err = new HttpError(429, "RATE_LIMITED", "Too many requests. Please try again later.", {
    retryAfterSeconds: result.retryAfterSeconds,
  });
  (err as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds = result.retryAfterSeconds;
  return err;
}

function rateLimitUnavailableError(result: RateLimitResult): HttpError {
  const retry = result.retryAfterSeconds || RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS;
  const err = new HttpError(
    503,
    "RATE_LIMIT_UNAVAILABLE",
    "Rate limiting temporarily unavailable. Please retry shortly.",
    { retryAfterSeconds: retry },
  );
  (err as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds = retry;
  return err;
}
