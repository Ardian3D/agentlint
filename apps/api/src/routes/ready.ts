import { Router } from "express";
import { getRequiredConfigStatus, type ApiEnv } from "@agentlint/config";
import type { DatabaseClient } from "../db.js";
import type { RedisClient } from "../redis.js";
import type { OperationsService } from "../services/operations/operations-service.js";

export type ReadyDeps = {
  env: ApiEnv;
  db: DatabaseClient;
  redis: RedisClient;
  /** When paid mode is enabled, readiness reports whether payment workers started. */
  x402Enabled?: boolean;
  paymentWorkersInitialized?: boolean;
  /** Phase 8: whether protected operator surface is configured (token present). */
  operatorSurfaceEnabled?: boolean;
  /** Phase 8: load authoritative operational controls for readiness. */
  operations?: OperationsService;
  /**
   * When false, process is draining or not yet listening — readiness must fail
   * without mutating data (Phase 9-B graceful shutdown).
   */
  isProcessReady?: () => boolean;
};

export type OperationalMode = "normal" | "intake_paused" | "execution_paused" | "maintenance";

function deriveOperationalMode(controls: {
  acceptNewFreeAudits: boolean;
  acceptNewPaidAudits: boolean;
  paymentIntakeEnabled: boolean;
  executeQueuedAudits: boolean;
  maintenanceMessage: string | null;
}): OperationalMode {
  if (
    !controls.acceptNewFreeAudits ||
    !controls.acceptNewPaidAudits ||
    !controls.paymentIntakeEnabled
  ) {
    if (controls.maintenanceMessage) return "maintenance";
    return "intake_paused";
  }
  if (!controls.executeQueuedAudits) return "execution_paused";
  if (controls.maintenanceMessage) return "maintenance";
  return "normal";
}

export function createReadyRouter(deps: ReadyDeps): Router {
  const router = Router();

  router.get("/ready", async (_req, res) => {
    // Drain/shutdown: fail readiness immediately without mutating data.
    const processReady = deps.isProcessReady ? deps.isProcessReady() : true;
    if (!processReady) {
      res.status(503).json({
        status: "not_ready",
        service: "agentlint-api",
        checks: {
          process: {
            ok: false,
            detail: "draining_or_starting",
          },
        },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const configStatus = getRequiredConfigStatus(deps.env);
    const [postgres, redis] = await Promise.all([deps.db.ping(), deps.redis.ping()]);

    const x402Enabled = Boolean(deps.x402Enabled);
    const paymentWorkersInitialized = Boolean(deps.paymentWorkersInitialized);
    const operatorSurfaceEnabled = Boolean(deps.operatorSurfaceEnabled);

    let controlsOk = true;
    let controlsDetail = "not_checked";
    let operationalMode: OperationalMode = "normal";

    if (deps.operations) {
      try {
        const controls = await deps.operations.getControls({ bypassCache: true });
        if (!controls || !Number.isInteger(controls.version) || controls.version < 1) {
          controlsOk = false;
          controlsDetail = "invalid_controls_row";
        } else {
          controlsOk = true;
          controlsDetail = "loadable";
          operationalMode = deriveOperationalMode(controls);
        }
      } catch {
        controlsOk = false;
        controlsDetail = "controls_load_failed";
      }
    }

    const checks = {
      process: {
        ok: true,
        detail: "running",
      },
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
      operations: {
        ok: controlsOk,
        operatorSurfaceEnabled,
        operationalMode,
        detail: controlsOk
          ? operatorSurfaceEnabled
            ? `controls ${controlsDetail}; operator surface enabled; mode=${operationalMode}`
            : `controls ${controlsDetail}; operator surface disabled (OPERATOR_TOKEN not configured); mode=${operationalMode}`
          : `controls unavailable: ${controlsDetail}`,
      },
    };

    // Core readiness: process running + config + postgres + redis + operational controls loadable.
    // Intentional intake/execution pause does NOT make the process unhealthy.
    // Operator surface disabled remains valid when token intentionally unset.
    // Never include connection strings, tokens, or secrets in this payload.
    const ready =
      checks.process.ok &&
      checks.config.ok &&
      checks.postgres.ok &&
      checks.redis.ok &&
      checks.operations.ok;

    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      service: "agentlint-api",
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
