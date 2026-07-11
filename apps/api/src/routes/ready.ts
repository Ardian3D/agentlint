import { Router } from "express";
import { getRequiredConfigStatus, type ApiEnv } from "@agentlint/config";
import type { DatabaseClient } from "../db.js";
import type { RedisClient } from "../redis.js";

export type ReadyDeps = {
  env: ApiEnv;
  db: DatabaseClient;
  redis: RedisClient;
};

export function createReadyRouter(deps: ReadyDeps): Router {
  const router = Router();

  router.get("/ready", async (_req, res) => {
    const configStatus = getRequiredConfigStatus(deps.env);
    const [postgres, redis] = await Promise.all([deps.db.ping(), deps.redis.ping()]);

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
    };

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
