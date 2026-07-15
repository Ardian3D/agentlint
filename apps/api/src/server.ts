import { loadApiEnv, loadRootEnvFile } from "@agentlint/config";
import { createApp } from "./app.js";
import { createDatabaseClient } from "./db.js";
import { createLogger } from "./logger.js";
import { createRedisClient } from "./redis.js";
import { parseStartWorkers, ProcessLifecycle } from "./lifecycle.js";

// Local dev: load repository-root `.env` if present (does not override shell/hosting env).
// Production: hosting injects DATABASE_URL / REDIS_URL; missing `.env` is a no-op.
// Never auto-run database migrations from this process (use `pnpm db:migrate:production`).
loadRootEnvFile();

const lifecycle = new ProcessLifecycle();

let env;
try {
  env = loadApiEnv();
} catch (error) {
  // Fail closed before serving traffic when required production config is missing/invalid.
  const message = error instanceof Error ? error.message : "Invalid API environment";
  console.error(`[agentlint-api] fatal startup config error: ${message}`);
  process.exit(1);
}

const logger = createLogger(env.LOG_LEVEL);
const db = createDatabaseClient(env.DATABASE_URL, {
  max: env.DATABASE_POOL_MAX,
  idleTimeoutMillis: env.DATABASE_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
});
const redis = createRedisClient(env.REDIS_URL);
const trustProxy = process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1";
/**
 * Worker topology (Phase 9-B):
 * - Default START_WORKERS=true: co-located audit/payment/alert workers in this API process.
 * - Jobs use Redis leases / payment fencing — safe across restarts; multi-replica is
 *   lease-safe for audit/payment work. MVP production still recommends 1 API replica
 *   unless capacity testing has been done (see docs/PRODUCTION_ARCHITECTURE.md).
 * - Set START_WORKERS=false only when a dedicated worker process is introduced later.
 * - This process never runs migrations.
 */
const startWorker = parseStartWorkers(process.env, true);

const app = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  trustProxy,
  startWorker,
  aiEnabled: process.env.AI_ENRICHMENT_ENABLED === "true",
  isProcessReady: () => lifecycle.isReady(),
});

const SHUTDOWN_TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 10_000) || 10_000;

const server = app.listen(env.PORT, () => {
  lifecycle.markRunning();
  logger.info(
    {
      port: env.PORT,
      startWorker,
      paymentWorkers: Boolean(app.locals.paymentWorkersInitialized),
    },
    "AgentLint API listening",
  );
});

server.on("error", (error) => {
  logger.error({ err: error }, "HTTP server failed to bind");
  process.exit(1);
});

async function shutdown(signal: string): Promise<void> {
  await lifecycle.runOnce(async () => {
    logger.info({ signal, timeoutMs: SHUTDOWN_TIMEOUT_MS }, "Shutting down AgentLint API");

    const forceTimer = setTimeout(() => {
      logger.error("Forced shutdown after timeout");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    // 1) Stop claiming new jobs / background evaluation
    try {
      app.locals.stopBackgroundTimers?.();
    } catch {
      // best effort
    }
    try {
      await app.locals.paymentWorker?.stop();
    } catch {
      // best effort
    }
    try {
      await app.locals.jobQueue?.stop();
    } catch {
      // best effort
    }

    // 2) Stop accepting new HTTP connections; allow in-flight requests to finish
    await new Promise<void>((resolve) => {
      server.close((closeError) => {
        if (closeError) {
          logger.error({ err: closeError }, "Error closing HTTP server");
        }
        resolve();
      });
    });

    // 3) Close pools
    try {
      await Promise.all([db.close(), redis.close()]);
      logger.info("Connections closed");
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, "Error during connection cleanup");
      clearTimeout(forceTimer);
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("unhandledRejection", (reason) => {
  logger.error(
    {
      reason:
        reason instanceof Error
          ? { name: reason.name, message: reason.message.slice(0, 200) }
          : "non_error_rejection",
    },
    "Unhandled promise rejection",
  );
});

process.on("uncaughtException", (error) => {
  logger.error(
    { err: { name: error.name, message: error.message.slice(0, 200) } },
    "Uncaught exception — initiating shutdown",
  );
  void shutdown("uncaughtException");
});
