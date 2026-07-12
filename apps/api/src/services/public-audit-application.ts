/**
 * Production public audit application service.
 * Only entry for POST /api/v1/audits — never accepts fixtures, report snapshots,
 * custom executors, private-target flags, or AI output.
 */

import { z } from "zod";
import { AuditOrchestrator, parseTargetUrl, TargetSafetyError } from "@agentlint/audit-engine";
import type { DatabaseClient } from "@agentlint/database";
import {
  DomainError,
  DomainErrorCode,
  toPublicProductStatus,
  publicHandleLogPrefix,
} from "@agentlint/shared";
import type { Logger } from "../logger.js";
import type { AuditJobQueue, AuditJobPayload } from "./audit-job-queue.js";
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
  jobQueue: AuditJobQueue;
  trustProxy: boolean;
  webBaseUrl: string;
  /** Defaults to DEFAULT_RATE_LIMITS; tests may inject higher limits. */
  rateLimits?: RateLimitConstants;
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

export class PublicAuditApplicationService {
  private readonly statusService: PublicAuditStatusService;
  private readonly reportService: PublicReportReadService;
  private readonly rateLimits: RateLimitConstants;

  constructor(private readonly deps: PublicAuditApplicationDeps) {
    this.statusService = new PublicAuditStatusService(deps.db, deps.hashSecret);
    this.reportService = new PublicReportReadService({
      db: deps.db,
      hashSecret: deps.hashSecret,
    });
    this.rateLimits = deps.rateLimits ?? DEFAULT_RATE_LIMITS;
  }

  async createAudit(ctx: CreateAuditRequestContext): Promise<{
    statusCode: number;
    body: CreateAuditAcceptedResponse;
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

    // Client-side style validation still enforced server-side as security authority
    let hostname: string;
    try {
      const parsedUrl = parseTargetUrl(body.targetUrl, {
        allowedPorts: [80, 443],
        allowIpLiterals: false,
      });
      hostname = parsedUrl.hostnameAscii;
      // Validate structural URL only — display URL comes from orchestrator prepare()
      void stripSensitiveUrl(parsedUrl.normalizedHref);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof TargetSafetyError) {
        throw mapTargetSafetyHttp(error);
      }
      throw new HttpError(400, "INVALID_TARGET_URL", "The target URL is invalid or unsupported.");
    }

    const clientIp = resolveClientIp(ctx.req, { trustProxy: this.deps.trustProxy });
    const ipLimit = await this.deps.rateLimiter.check(this.rateLimits.auditCreatePerIp, clientIp);
    if (!ipLimit.allowed) {
      throw rateLimitError(ipLimit);
    }

    const targetLimit = await this.deps.rateLimiter.check(
      this.rateLimits.auditCreatePerTarget,
      hostname.toLowerCase(),
    );
    if (!targetLimit.allowed) {
      throw rateLimitError(targetLimit);
    }

    const orchestrator = AuditOrchestrator.create({
      db: this.deps.db,
      hashSecret: this.deps.hashSecret,
    });

    let prepared;
    try {
      prepared = await orchestrator.prepare({
        targetUrl: body.targetUrl,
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
      // parseTargetUrl / schema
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
        rateLimit: ipLimit,
      };
    }

    // Enqueue execution for new or still-pending audits
    if (prepared.created || prepared.status === "pending") {
      const job: AuditJobPayload = {
        schemaVersion: "audit-job-v1",
        auditId: prepared.auditId,
        publicHandle: prepared.publicHandle,
        requestUrl: prepared.requestUrl,
        displayUrl: prepared.displayUrl,
        hostname: prepared.hostname,
        source: "web",
        requestId: ctx.requestId,
        serviceName: body.serviceName,
        serviceDescription: body.serviceDescription,
        enqueuedAt: new Date().toISOString(),
        attempt: 0,
      };
      await this.deps.jobQueue.enqueue(job);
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
      rateLimit: ipLimit,
    };
  }

  async getStatus(publicHandle: string, req: CreateAuditRequestContext["req"]) {
    const clientIp = resolveClientIp(req, { trustProxy: this.deps.trustProxy });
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

function stripSensitiveUrl(href: string): string {
  try {
    const u = new URL(href);
    u.username = "";
    u.password = "";
    // Drop query for privacy (may contain tokens)
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return href;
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
      "INVALID_TARGET_URL",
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
