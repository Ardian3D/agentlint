/**
 * Protected internal operator API (Phase 8).
 * Disabled when OPERATOR_TOKEN is missing/weak.
 * Anti-enumeration: unauthenticated → 404; never expose token.
 */

import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import type { Logger } from "../logger.js";
import { HttpError } from "../middleware/error-handler.js";
import type { RequestWithId } from "../middleware/request-id.js";
import {
  authenticateOperator,
  isOperatorTokenConfigured,
  type OperatorAuthConfig,
} from "../services/operations/operator-auth.js";
import type { OperationsService } from "../services/operations/operations-service.js";
import type { MetricsService } from "../services/operations/metrics-service.js";
import type { RetentionService } from "../services/operations/retention-service.js";
import type { DiagnosticsService } from "../services/operations/diagnostics-service.js";
import { RateLimiter, resolveClientIp, type RateLimitConfig } from "../services/rate-limit.js";
import { WorkerHeartbeat } from "../services/operations/worker-heartbeat.js";
import type { RedisClient } from "../redis.js";

const OPERATOR_RATE_LIMIT: RateLimitConfig = {
  namespace: "rl:operator",
  limit: 60,
  windowSeconds: 60,
};

const controlsPatchSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    acceptNewFreeAudits: z.boolean().optional(),
    acceptNewPaidAudits: z.boolean().optional(),
    executeQueuedAudits: z.boolean().optional(),
    aiEnrichmentEnabled: z.boolean().optional(),
    paymentIntakeEnabled: z.boolean().optional(),
    maintenanceMessage: z.string().max(500).nullable().optional(),
  })
  .strict();

const denylistCreateSchema = z
  .object({
    ruleType: z.enum(["exact_hostname", "hostname_suffix", "exact_origin"]),
    value: z.string().min(1).max(253),
    reasonCode: z.string().min(1).max(64).optional(),
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export type InternalOperationsRouterDeps = {
  operations: OperationsService;
  metrics: MetricsService;
  retention: RetentionService;
  diagnostics: DiagnosticsService;
  operatorAuth: OperatorAuthConfig;
  rateLimiter: RateLimiter;
  redis: RedisClient;
  logger: Logger;
  trustProxy: boolean;
  /** When false, all routes return 404 (surface not mounted / disabled). */
  enabled: boolean;
};

function setNoStore(res: Response): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

export function createInternalOperationsRouter(deps: InternalOperationsRouterDeps): Router {
  const router = Router();

  // Never allow CORS credentials patterns on internal routes
  router.use((_req, res, next) => {
    setNoStore(res);
    // Explicitly strip any Acces-Control that might be inherited
    res.removeHeader("Access-Control-Allow-Origin");
    next();
  });

  if (!deps.enabled || !isOperatorTokenConfigured(deps.operatorAuth.token)) {
    // Surface disabled: all paths under this router → 404 (anti-enumeration)
    router.use((_req, _res, next) => {
      next(new HttpError(404, "NOT_FOUND", "Not found."));
    });
    return router;
  }

  async function requireOperator(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientIp = resolveClientIp(req, { trustProxy: deps.trustProxy });
      const limit = await deps.rateLimiter.check(OPERATOR_RATE_LIMIT, clientIp);
      if (!limit.allowed) {
        if (limit.retryAfterSeconds > 0) {
          res.setHeader("Retry-After", String(limit.retryAfterSeconds));
        }
        // Still 404 for invalid auth; 429 only when authenticated path is rate limited
        // Use 429 here only after we know surface is enabled — still no token leak.
        next(new HttpError(429, "RATE_LIMITED", "Too many operator requests. Retry shortly."));
        return;
      }

      const auth = authenticateOperator(
        deps.operatorAuth,
        req.header("authorization") ?? undefined,
      );
      if (!auth.ok) {
        // Anti-enumeration: treat missing/invalid as not found
        next(new HttpError(404, "NOT_FOUND", "Not found."));
        return;
      }
      (req as Request & { operatorLabel?: string }).operatorLabel = auth.operatorLabel;
      next();
    } catch (error) {
      next(error);
    }
  }

  router.get(
    "/status",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const controls = await deps.operations.getControls({ bypassCache: true });
        const heartbeats = await WorkerHeartbeat.list(deps.redis);
        res.status(200).json({
          data: {
            controls: {
              acceptNewFreeAudits: controls.acceptNewFreeAudits,
              acceptNewPaidAudits: controls.acceptNewPaidAudits,
              executeQueuedAudits: controls.executeQueuedAudits,
              aiEnrichmentEnabled: controls.aiEnrichmentEnabled,
              paymentIntakeEnabled: controls.paymentIntakeEnabled,
              maintenanceMessage: controls.maintenanceMessage,
              version: controls.version,
              updatedAt: controls.updatedAt,
              updatedBy: controls.updatedBy,
            },
            workers: heartbeats.map((h) => ({
              workerType: h.payload.workerType,
              at: h.payload.at,
              // never instance secrets
            })),
          },
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    "/controls",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = controlsPatchSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(400, "INVALID_REQUEST", "Invalid control patch.");
        }
        const { expectedVersion, ...rest } = parsed.data;
        const operatorLabel =
          (req as Request & { operatorLabel?: string }).operatorLabel ?? "operator";
        const result = await deps.operations.updateControls({
          expectedVersion,
          patch: rest,
          operatorLabel,
          requestId: (req as RequestWithId).requestId,
        });
        if (!result.ok) {
          throw new HttpError(
            result.code === "VERSION_CONFLICT" ? 409 : 400,
            result.code,
            result.message,
          );
        }
        res.status(200).json({
          data: { controls: result.controls },
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/metrics",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const format = typeof req.query.format === "string" ? req.query.format : "json";
        const metrics = await deps.metrics.collect();
        // Guard: never include high-cardinality secrets in serialized form
        const serialized = JSON.stringify(metrics);
        if (
          /postgresql:\/\//i.test(serialized) ||
          /PAYMENT-SIGNATURE/i.test(serialized) ||
          /0x[a-fA-F0-9]{40}/.test(serialized)
        ) {
          deps.logger.warn(
            { event: "metrics_redaction_guard" },
            "Metrics payload failed safety check",
          );
          throw new HttpError(500, "INTERNAL_ERROR", "Metrics unavailable.");
        }
        if (format === "prometheus") {
          res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
          res.status(200).send(deps.metrics.toPrometheus(metrics));
          return;
        }
        res.status(200).json({
          data: metrics,
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/diagnostics",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const diag = await deps.diagnostics.collect();
        res.status(200).json({
          data: diag,
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/denylist",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rules = await deps.operations.listDenylist();
        res.status(200).json({
          data: { rules },
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/denylist",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = denylistCreateSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new HttpError(400, "INVALID_REQUEST", "Invalid denylist rule.");
        }
        const operatorLabel =
          (req as Request & { operatorLabel?: string }).operatorLabel ?? "operator";
        const result = await deps.operations.addDenylistRule({
          ruleType: parsed.data.ruleType,
          value: parsed.data.value,
          reasonCode: parsed.data.reasonCode,
          expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
          operatorLabel,
          requestId: (req as RequestWithId).requestId,
        });
        if (!result.ok) {
          throw new HttpError(400, result.code, result.message);
        }
        res.status(201).json({
          data: { rule: result.rule },
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete(
    "/denylist/:id",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const id = typeof req.params.id === "string" ? req.params.id : "";
        if (!/^[0-9a-f-]{36}$/i.test(id)) {
          throw new HttpError(404, "NOT_FOUND", "Not found.");
        }
        const operatorLabel =
          (req as Request & { operatorLabel?: string }).operatorLabel ?? "operator";
        const result = await deps.operations.disableDenylistRule({
          id,
          operatorLabel,
          requestId: (req as RequestWithId).requestId,
        });
        if (!result.ok) {
          throw new HttpError(404, "NOT_FOUND", "Not found.");
        }
        res.status(200).json({
          data: { rule: result.rule },
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/retention/dry-run",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const plan = await deps.retention.dryRun();
        const operatorLabel =
          (req as Request & { operatorLabel?: string }).operatorLabel ?? "operator";
        await deps.operations.appendOperatorEvent({
          eventType: "retention_dry_run",
          operatorLabel,
          requestId: (req as RequestWithId).requestId,
          objectType: "retention",
          afterState: { candidates: plan.candidates },
          result: "dry_run",
        });
        res.status(200).json({
          data: plan,
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/retention/apply",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const operatorLabel =
          (req as Request & { operatorLabel?: string }).operatorLabel ?? "operator";
        const plan = await deps.retention.apply({
          operatorLabel,
          requestId: (req as RequestWithId).requestId,
        });
        res.status(200).json({
          data: plan,
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/events",
    requireOperator,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const events = await deps.operations.listOperatorEvents(50);
        res.status(200).json({
          data: { events },
          meta: { requestId: (req as RequestWithId).requestId },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
