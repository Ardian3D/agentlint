import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { ApiEnv } from "@agentlint/config";
import type { Logger } from "./logger.js";
import type { DatabaseClient } from "./db.js";
import type { RedisClient } from "./redis.js";
import { requestIdMiddleware } from "./middleware/request-id.js";
import { createErrorHandler, notFoundHandler, HttpError } from "./middleware/error-handler.js";
import { createHealthRouter } from "./routes/health.js";
import { createReadyRouter } from "./routes/ready.js";
import { createAuditsRouter } from "./routes/audits.js";
import { createReportsRouter } from "./routes/reports.js";
import { createAspRouter } from "./routes/asp.js";
import {
  RateLimiter,
  type RateLimitConstants,
  DEFAULT_RATE_LIMITS,
} from "./services/rate-limit.js";
import { AuditJobQueue } from "./services/audit-job-queue.js";
import { PublicAuditApplicationService } from "./services/public-audit-application.js";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import {
  createFacilitatorAdapter,
  PaymentApplicationService,
  PaymentReconciliationService,
  PaymentWorker,
  SettledAuditRecoveryService,
  loadX402Config,
  type FacilitatorTransport,
  type OfficialOkxFacilitatorClient,
  type OkxClientFactory,
} from "@agentlint/payments";

export type CreateAppOptions = {
  env: ApiEnv;
  logger: Logger;
  db: DatabaseClient;
  redis: RedisClient;
  version?: string;
  /** Injected job queue (tests may provide a stub). When omitted, created and started. */
  jobQueue?: AuditJobQueue;
  /** When false, do not start the background worker (tests). Default true. */
  startWorker?: boolean;
  trustProxy?: boolean;
  aiEnabled?: boolean;
  /**
   * Optional rate-limit constants (tests may raise limits to avoid cross-run Redis residue).
   * Production always uses DEFAULT_RATE_LIMITS.
   */
  rateLimits?: RateLimitConstants;
  /** Injected facilitator transport for tests (never network). */
  facilitatorTransport?: FacilitatorTransport;
  /** Inject official OKX client (tests assert production wiring without network). */
  okxClient?: OfficialOkxFacilitatorClient;
  okxClientFactory?: OkxClientFactory;
  /** Override process env for x402 config (tests). */
  x402Env?: NodeJS.ProcessEnv;
  /** Start payment reconciliation/recovery worker. Default follows startWorker. */
  startPaymentWorker?: boolean;
};

export type AppWithServices = Express & {
  locals: Express["locals"] & {
    jobQueue?: AuditJobQueue;
    auditService?: PublicAuditApplicationService;
    paymentWorker?: PaymentWorker;
    paymentService?: PaymentApplicationService;
    /** True when X402 paid mode is on and payment worker was started with this process. */
    paymentWorkersInitialized?: boolean;
    x402Enabled?: boolean;
  };
};

export function createApp(options: CreateAppOptions): AppWithServices {
  const {
    env,
    logger,
    db,
    redis,
    version = "0.1.0",
    startWorker = true,
    trustProxy = false,
    aiEnabled = process.env.AI_ENRICHMENT_ENABLED === "true",
  } = options;
  const app = express() as AppWithServices;

  app.disable("x-powered-by");
  if (trustProxy) {
    app.set("trust proxy", 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: false, // API returns JSON only
      crossOriginResourcePolicy: { policy: "same-site" },
      referrerPolicy: { policy: "no-referrer" },
    }),
  );
  app.use(
    cors({
      origin: env.CORS_ORIGINS.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      credentials: false,
      methods: ["GET", "POST", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Idempotency-Key",
        "X-Request-Id",
        "PAYMENT-SIGNATURE",
        "Payment-Signature",
      ],
      exposedHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE"],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: "16kb" }));
  app.use(requestIdMiddleware);

  // Security headers for all responses
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  // Status/report reads: fail-open when Redis limiter errors (documented).
  const rateLimiter = new RateLimiter(redis, env.PERSISTENCE_HASH_SECRET, logger, true);
  // Audit create: fail-closed when Redis limiter is unavailable.
  const createRateLimiter = new RateLimiter(redis, env.PERSISTENCE_HASH_SECRET, logger, false);
  const rateLimits = options.rateLimits ?? DEFAULT_RATE_LIMITS;
  const jobQueue =
    options.jobQueue ??
    new AuditJobQueue({
      redis,
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      aiEnabled,
      maxAttempts: Number(process.env.AUDIT_QUEUE_MAX_ATTEMPTS ?? 3) || 3,
      leaseMs: Number(process.env.AUDIT_QUEUE_LEASE_MS ?? 120_000) || 120_000,
      orphanGraceMs: Number(process.env.AUDIT_QUEUE_ORPHAN_GRACE_MS ?? 60_000) || 60_000,
      orphanRecoveryBatchSize: Number(process.env.AUDIT_QUEUE_ORPHAN_BATCH ?? 20) || 20,
    });

  if (startWorker && !options.jobQueue) {
    jobQueue.start();
  }

  const auditService = new PublicAuditApplicationService({
    db,
    hashSecret: env.PERSISTENCE_HASH_SECRET,
    logger,
    rateLimiter,
    createRateLimiter,
    jobQueue,
    trustProxy,
    webBaseUrl: env.WEB_BASE_URL,
    rateLimits,
  });

  // Phase 7 x402 — disabled by default; paid surface is POST /asp/v1/audit only.
  // Production: official OKXFacilitatorClient via createFacilitatorAdapter (packages/payments).
  // Tests: inject facilitatorTransport (offline) — never network.
  const x402Env = options.x402Env ?? process.env;
  const x402Config = loadX402Config(x402Env);
  const facilitator = createFacilitatorAdapter({
    config: x402Config,
    transport: options.facilitatorTransport,
    okxClient: options.okxClient,
    okxClientFactory: options.okxClientFactory,
    nodeEnv: String(x402Env.NODE_ENV ?? env.NODE_ENV ?? "development"),
  });
  const paymentService = new PaymentApplicationService({
    db,
    hashSecret: env.PERSISTENCE_HASH_SECRET,
    config: x402Config,
    facilitator,
    log: (msg, fields) => logger.info(fields ?? {}, msg),
  });

  const paymentReconciliation = new PaymentReconciliationService({
    db,
    facilitator,
    log: (msg, fields) => logger.info(fields ?? {}, msg),
  });
  const settledAuditRecovery = new SettledAuditRecoveryService({
    db,
    hashSecret: env.PERSISTENCE_HASH_SECRET,
    createAudit: async (input) => {
      const result = await auditService.createAudit({
        body: input.body,
        idempotencyKey: input.idempotencyKey,
        requestId: input.requestId,
        req: { ip: "127.0.0.1", socket: { remoteAddress: "127.0.0.1" }, headers: {} },
      });
      return {
        publicHandle: result.body.data.publicHandle,
        auditId: result.auditId,
        statusCode: result.statusCode,
      };
    },
    log: (msg, fields) => logger.info(fields ?? {}, msg),
  });
  const paymentWorker = new PaymentWorker({
    reconciliation: paymentReconciliation,
    recovery: settledAuditRecovery,
    log: (msg, fields) => logger.info(fields ?? {}, msg),
  });

  // Payment worker starts with API when paid mode is enabled (X402_ENABLED=true).
  // Already-settled rows are never settled again; worker only reconciles pending + recovers attach.
  const startPaymentWorker = options.startPaymentWorker ?? startWorker;
  const paymentWorkersInitialized = Boolean(startPaymentWorker && x402Config.enabled);
  if (paymentWorkersInitialized) {
    paymentWorker.start();
  }

  app.locals.jobQueue = jobQueue;
  app.locals.auditService = auditService;
  app.locals.paymentWorker = paymentWorker;
  app.locals.paymentService = paymentService;
  app.locals.paymentWorkersInitialized = paymentWorkersInitialized;
  app.locals.x402Enabled = x402Config.enabled;

  app.use(createHealthRouter(version));
  app.use(
    createReadyRouter({
      env,
      db,
      redis,
      x402Enabled: x402Config.enabled,
      paymentWorkersInitialized,
    }),
  );

  // PRD §23.4 / §23.6 public API (versioned under /api/v1) — free/preview create path.
  app.use("/api/v1/audits", createAuditsRouter(auditService));
  app.use("/api/v1/reports", createReportsRouter(auditService));

  // PRD §23.5 paid A2MCP endpoint + payment status restoration
  app.use(
    "/asp/v1",
    createAspRouter({
      paymentService,
      auditService,
      rateLimiter,
      rateLimits,
      trustProxy,
    }),
  );

  // Map domain errors that escape services
  app.use(
    (err: unknown, _req: express.Request, _res: express.Response, next: express.NextFunction) => {
      if (err instanceof DomainError) {
        if (
          err.code === DomainErrorCode.NOT_FOUND ||
          err.code === DomainErrorCode.AUDIT_NOT_FOUND
        ) {
          next(new HttpError(404, "NOT_FOUND", "Resource not found."));
          return;
        }
        if (err.code === DomainErrorCode.IDEMPOTENCY_CONFLICT) {
          next(new HttpError(409, "IDEMPOTENCY_CONFLICT", err.message));
          return;
        }
        next(new HttpError(400, "INVALID_REQUEST", "Invalid request."));
        return;
      }
      // Body parser size errors
      if (
        err &&
        typeof err === "object" &&
        "type" in err &&
        (err as { type?: string }).type === "entity.too.large"
      ) {
        next(new HttpError(400, "REQUEST_BODY_TOO_LARGE", "Request body is too large."));
        return;
      }
      next(err);
    },
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
