import { randomBytes } from "node:crypto";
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
import { createOkxAuditRouter } from "./routes/okx-audit.js";
import { createInternalOperationsRouter } from "./routes/internal-operations.js";
import {
  RateLimiter,
  type RateLimitConstants,
  DEFAULT_RATE_LIMITS,
} from "./services/rate-limit.js";
import { AuditJobQueue } from "./services/audit-job-queue.js";
import { PublicAuditApplicationService } from "./services/public-audit-application.js";
import { PublicAuditStatusService } from "./services/public-audit-status.js";
import { PublicReportReadService } from "./services/public-report-read-model.js";
import { OkxFreeAuditService } from "./services/okx-free-audit.js";
import { OperationsService } from "./services/operations/operations-service.js";
import { MetricsService } from "./services/operations/metrics-service.js";
import { RetentionService } from "./services/operations/retention-service.js";
import { DiagnosticsService } from "./services/operations/diagnostics-service.js";
import { EconomicsService } from "./services/operations/economics-service.js";
import { AlertEvaluator } from "./services/operations/alert-evaluator.js";
import {
  ConcurrencyLeaseManager,
  DEFAULT_CONCURRENCY,
} from "./services/operations/concurrency-lease.js";
import { isOperatorTokenConfigured } from "./services/operations/operator-auth.js";
import { WorkerHeartbeat } from "./services/operations/worker-heartbeat.js";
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
  /** Override OPERATOR_TOKEN for tests. */
  operatorToken?: string;
  operatorLabel?: string;
  /** Free A2MCP marketplace endpoint wait tuning (tests only; production derives from AUDIT_MAX_TOTAL_MS). */
  okxAudit?: { completionWaitMs?: number; pollIntervalMs?: number };
  /** Injected operations service (tests). */
  operations?: OperationsService;
  /**
   * When false during drain/startup, `/ready` returns 503 without mutating data.
   * Production server wires ProcessLifecycle.isReady.
   */
  isProcessReady?: () => boolean;
  /** Optional cleanup for alert/payment heartbeat timers on shutdown. */
  onStopBackgroundTimers?: () => void;
};

export type AppWithServices = Express & {
  locals: Express["locals"] & {
    jobQueue?: AuditJobQueue;
    auditService?: PublicAuditApplicationService;
    paymentWorker?: PaymentWorker;
    paymentService?: PaymentApplicationService;
    operations?: OperationsService;
    /** True when X402 paid mode is on and payment worker was started with this process. */
    paymentWorkersInitialized?: boolean;
    x402Enabled?: boolean;
    operatorSurfaceEnabled?: boolean;
    /** Stop background intervals (alerts/heartbeats). */
    stopBackgroundTimers?: () => void;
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
    isProcessReady,
  } = options;
  const app = express() as AppWithServices;
  const backgroundTimers: Array<ReturnType<typeof setInterval>> = [];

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

  // Phase 8 operational controls (DB-backed).
  const operations =
    options.operations ??
    new OperationsService({
      db,
      logger,
    });
  // Fire-and-forget ensure singleton; hot paths call getControls which ensures if missing.
  void operations.init().catch((err) => {
    logger.warn(
      { err: err instanceof Error ? err.name : "ops_init_error" },
      "Operational controls init deferred",
    );
  });

  const concurrency = new ConcurrencyLeaseManager(
    redis,
    env.PERSISTENCE_HASH_SECRET,
    logger,
    false,
  );
  const globalConcMax =
    Number(process.env.AUDIT_GLOBAL_CONCURRENCY ?? DEFAULT_CONCURRENCY.globalOutbound.max) ||
    DEFAULT_CONCURRENCY.globalOutbound.max;
  const perHostConcMax =
    Number(process.env.AUDIT_PER_HOST_CONCURRENCY ?? DEFAULT_CONCURRENCY.perHost.max) ||
    DEFAULT_CONCURRENCY.perHost.max;
  const workerInstanceId = randomBytes(8).toString("hex");
  const auditHeartbeat = new WorkerHeartbeat(redis, "audit_queue", workerInstanceId);
  const orphanHeartbeat = new WorkerHeartbeat(redis, "audit_orphan_recovery", workerInstanceId);
  const paymentReconcileHeartbeat = new WorkerHeartbeat(
    redis,
    "payment_reconciliation",
    workerInstanceId,
  );
  const settledRecoveryHeartbeat = new WorkerHeartbeat(
    redis,
    "settled_audit_recovery",
    workerInstanceId,
  );
  const alertHeartbeat = new WorkerHeartbeat(redis, "alert_evaluator", workerInstanceId);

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
      isExecutionEnabled: () => operations.isExecutionEnabled(),
      checkTargetDenylist: async (input) => {
        const r = await operations.checkTargetDenylist(input);
        return r.blocked ? { blocked: true, reasonCode: r.reasonCode } : { blocked: false };
      },
      isAiEnrichmentEnabled: () => operations.isAiEnrichmentEnabled(),
      acquireExecutionPermits: async (hostname: string) => {
        const global = await concurrency.acquire({
          ...DEFAULT_CONCURRENCY.globalOutbound,
          max: globalConcMax,
        });
        if (!global.acquired) {
          return {
            ok: false as const,
            retryAfterSeconds: global.retryAfterSeconds,
            unavailable: global.unavailable,
          };
        }
        const host = await concurrency.acquire(
          { ...DEFAULT_CONCURRENCY.perHost, max: perHostConcMax },
          hostname.toLowerCase(),
        );
        if (!host.acquired) {
          await concurrency.release(
            { ...DEFAULT_CONCURRENCY.globalOutbound, max: globalConcMax },
            global.leaseId,
          );
          return {
            ok: false as const,
            retryAfterSeconds: host.retryAfterSeconds,
            unavailable: host.unavailable,
          };
        }
        return {
          ok: true as const,
          release: async () => {
            await concurrency.release(
              { ...DEFAULT_CONCURRENCY.perHost, max: perHostConcMax },
              host.leaseId,
              hostname.toLowerCase(),
            );
            await concurrency.release(
              { ...DEFAULT_CONCURRENCY.globalOutbound, max: globalConcMax },
              global.leaseId,
            );
          },
        };
      },
      onHeartbeat: async () => {
        await auditHeartbeat.beat();
        await orphanHeartbeat.beat();
      },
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
    operations,
  });

  // Paid recovery/create after settlement: must not be blocked by free intake pause.
  const paidAuditService = new PublicAuditApplicationService({
    db,
    hashSecret: env.PERSISTENCE_HASH_SECRET,
    logger,
    rateLimiter,
    createRateLimiter,
    jobQueue,
    trustProxy,
    webBaseUrl: env.WEB_BASE_URL,
    rateLimits,
    operations,
    skipFreeIntakeGate: true,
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
      // Settled-without-audit recovery must work even when free intake is paused.
      const result = await paidAuditService.createAudit({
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
  // Intake kill switch does NOT stop reconciliation workers.
  const startPaymentWorker = options.startPaymentWorker ?? startWorker;
  const paymentWorkersInitialized = Boolean(startPaymentWorker && x402Config.enabled);
  if (paymentWorkersInitialized) {
    paymentWorker.start();
    // Heartbeats for payment workers (distinct types; same process instance id).
    const paymentBeatTimer = setInterval(() => {
      void paymentReconcileHeartbeat.beat().catch(() => undefined);
      void settledRecoveryHeartbeat.beat().catch(() => undefined);
    }, 20_000);
    if (typeof paymentBeatTimer === "object" && "unref" in paymentBeatTimer) {
      paymentBeatTimer.unref();
    }
    backgroundTimers.push(paymentBeatTimer);
    void paymentReconcileHeartbeat.beat().catch(() => undefined);
    void settledRecoveryHeartbeat.beat().catch(() => undefined);
  }

  const metricsService = new MetricsService({ db, redis, operations });
  const retentionService = new RetentionService({ db, logger, operations });
  const diagnosticsService = new DiagnosticsService(db);
  const economicsService = new EconomicsService({
    db,
    hashSecret: env.PERSISTENCE_HASH_SECRET,
  });
  const alertEvaluator = new AlertEvaluator({
    db,
    redis,
    logger,
    operations,
    lastRetentionFailed: () => retentionService.lastRetentionFailed(),
  });

  // Background alert evaluation loop (non-fatal; never blocks public requests)
  if (startWorker) {
    const alertTimer = setInterval(() => {
      void (async () => {
        try {
          await alertHeartbeat.beat();
          await alertEvaluator.evaluate();
        } catch {
          // never crash
        }
      })();
    }, 60_000);
    if (typeof alertTimer === "object" && "unref" in alertTimer) {
      alertTimer.unref();
    }
    backgroundTimers.push(alertTimer);
  }

  const stopBackgroundTimers = (): void => {
    for (const timer of backgroundTimers) {
      clearInterval(timer);
    }
    backgroundTimers.length = 0;
    options.onStopBackgroundTimers?.();
  };

  const operatorToken = options.operatorToken ?? process.env.OPERATOR_TOKEN;
  const operatorLabel = options.operatorLabel ?? process.env.OPERATOR_LABEL ?? "operator";
  const operatorSurfaceEnabled = isOperatorTokenConfigured(operatorToken);

  app.locals.jobQueue = jobQueue;
  app.locals.auditService = auditService;
  app.locals.paymentWorker = paymentWorker;
  app.locals.paymentService = paymentService;
  app.locals.operations = operations;
  app.locals.paymentWorkersInitialized = paymentWorkersInitialized;
  app.locals.x402Enabled = x402Config.enabled;
  app.locals.operatorSurfaceEnabled = operatorSurfaceEnabled;
  app.locals.economics = economicsService;
  app.locals.alerts = alertEvaluator;
  app.locals.stopBackgroundTimers = stopBackgroundTimers;

  app.use(createHealthRouter(version));
  app.use(
    createReadyRouter({
      env,
      db,
      redis,
      x402Enabled: x402Config.enabled,
      paymentWorkersInitialized,
      operatorSurfaceEnabled,
      operations,
      isProcessReady,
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
      auditService: paidAuditService,
      rateLimiter,
      createRateLimiter,
      rateLimits,
      trustProxy,
      operations,
    }),
  );

  // Free A2MCP marketplace endpoint (POST /asp/v1/okx-audit) — no payment, no wallet.
  // Reuses the free auditService (intake gate + shared create limits + queue),
  // waits server-side for the deterministic result, and returns it directly.
  const okxFreeAuditService = new OkxFreeAuditService({
    createAudit: (ctx) => auditService.createAudit(ctx),
    statusReader: new PublicAuditStatusService(db, env.PERSISTENCE_HASH_SECRET),
    reportReader: new PublicReportReadService({
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      log: (msg, fields) => logger.info(fields ?? {}, msg),
    }),
    webBaseUrl: env.WEB_BASE_URL,
    logger,
    completionWaitMs: options.okxAudit?.completionWaitMs,
    pollIntervalMs: options.okxAudit?.pollIntervalMs,
  });
  app.use(
    "/asp/v1",
    createOkxAuditRouter({
      service: okxFreeAuditService,
      createRateLimiter,
      rateLimits,
      trustProxy,
    }),
  );

  // Phase 8 protected operator API — disabled without strong OPERATOR_TOKEN.
  app.use(
    "/internal/v1/operations",
    createInternalOperationsRouter({
      operations,
      metrics: metricsService,
      retention: retentionService,
      diagnostics: diagnosticsService,
      economics: economicsService,
      alerts: alertEvaluator,
      operatorAuth: {
        token: operatorToken,
        operatorLabel,
      },
      rateLimiter: createRateLimiter,
      redis,
      logger,
      trustProxy,
      enabled: operatorSurfaceEnabled,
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
