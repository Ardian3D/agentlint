import { loadApiEnv, loadRootEnvFile } from "@agentlint/config";
import { createApp } from "./app.js";
import { createDatabaseClient } from "./db.js";
import { createLogger } from "./logger.js";
import { createRedisClient } from "./redis.js";

// Local dev: load repository-root `.env` if present (does not override shell/hosting env).
// Production: hosting injects DATABASE_URL / REDIS_URL; missing `.env` is a no-op.
loadRootEnvFile();

const env = loadApiEnv();
const logger = createLogger(env.LOG_LEVEL);
const db = createDatabaseClient(env.DATABASE_URL, {
  max: env.DATABASE_POOL_MAX,
  idleTimeoutMillis: env.DATABASE_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
});
const redis = createRedisClient(env.REDIS_URL);
const trustProxy = process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1";
const app = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  trustProxy,
  startWorker: true,
  aiEnabled: process.env.AI_ENRICHMENT_ENABLED === "true",
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "AgentLint API listening");
});

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down AgentLint API");

  const forceTimer = setTimeout(() => {
    logger.error("Forced shutdown after timeout");
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  // Stop workers before closing connections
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

  server.close(async (closeError) => {
    if (closeError) {
      logger.error({ err: closeError }, "Error closing HTTP server");
    }

    try {
      await Promise.all([db.close(), redis.close()]);
      logger.info("Connections closed");
      process.exit(closeError ? 1 : 0);
    } catch (error) {
      logger.error({ err: error }, "Error during connection cleanup");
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
