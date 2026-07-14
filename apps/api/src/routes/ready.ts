import { Router } from "express";
import { getRequiredConfigStatus, type ApiEnv } from "@agentlint/config";
import type { DatabaseClient } from "../db.js";
import type { RedisClient } from "../redis.js";

export type ReadyDeps = {
  env: ApiEnv;
  db: DatabaseClient;
  redis: RedisClient;
  /** When paid mode is enabled, readiness reports whether payment workers started. */
  x402Enabled?: boolean;
  paymentWorkersInitialized?: boolean;
  /** Phase 8: whether protected operator surface is configured (token present). */
  operatorSurfaceEnabled?: boolean;
};

export function createReadyRouter(deps: ReadyDeps): Router {
  const router = Router();

  router.get("/ready", async (_req, res) => {
    const configStatus = getRequiredConfigStatus(deps.env);
    const [postgres, redis] = await Promise.all([deps.db.ping(), deps.redis.ping()]);

    const x402Enabled = Boolean(deps.x402Enabled);
    const paymentWorkersInitialized = Boolean(deps.paymentWorkersInitialized);
    const operatorSurfaceEnabled = Boolean(deps.operatorSurfaceEnabled);

    const checks = {
      config: {
        ok: configStatus.ok,
        details: configStatus.checks.map((c) => ({ name: c.name, ok: c.ok, detail: c.detail })),
      },
      postgres: {
        ok: postgres.ok,
        detail: postgres.ok ? "reachable" : postgres.error,
      },
      redis: {
        ok: redis.ok,
        detail: redis.ok ? "reachable" : redis.error,
      },
      // Informational only: a stopped API does not imply payment failure.
      // When X402 is enabled, report whether reconciliation/recovery workers started.
      payments: {
        ok: true,
        x402Enabled,
        paymentWorkersInitialized,
        detail: x402Enabled
          ? paymentWorkersInitialized
            ? "payment workers initialized"
            : "paid mode enabled; payment workers not started in this process"
          : "paid mode disabled",
      },
      // Informational: operator surface disabled is valid (default). Never include token.
      operations: {
        ok: true,
        operatorSurfaceEnabled,
        detail: operatorSurfaceEnabled
          ? "operator surface enabled"
          : "operator surface disabled (OPERATOR_TOKEN not configured)",
      },
    };

    // Core readiness remains config + postgres + redis.
    // Payment worker init is reported for ops; it does not gate HTTP readiness alone
    // (tests may inject startWorker=false with X402 on; production server starts workers).
    const ready = checks.config.ok && checks.postgres.ok && checks.redis.ok;

    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      service: "agentlint-api",
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
