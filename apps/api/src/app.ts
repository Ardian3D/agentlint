import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { ApiEnv } from "@agentlint/config";
import type { Logger } from "./logger.js";
import type { DatabaseClient } from "./db.js";
import type { RedisClient } from "./redis.js";
import { requestIdMiddleware } from "./middleware/request-id.js";
import { createErrorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { createHealthRouter } from "./routes/health.js";
import { createReadyRouter } from "./routes/ready.js";

export type CreateAppOptions = {
  env: ApiEnv;
  logger: Logger;
  db: DatabaseClient;
  redis: RedisClient;
  version?: string;
};

export function createApp(options: CreateAppOptions): Express {
  const { env, logger, db, redis, version = "0.1.0" } = options;
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGINS.split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      credentials: false,
    }),
  );
  app.use(express.json({ limit: "32kb" }));
  app.use(requestIdMiddleware);

  app.use(createHealthRouter(version));
  app.use(createReadyRouter({ env, db, redis }));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
