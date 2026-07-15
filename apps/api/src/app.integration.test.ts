import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { loadApiEnv } from "@agentlint/config";
import { createApp } from "./app.js";
import { createDatabaseClient } from "./db.js";
import { createLogger } from "./logger.js";
import { createRedisClient } from "./redis.js";
import { HttpError } from "./middleware/error-handler.js";
import express from "express";
import { requestIdMiddleware } from "./middleware/request-id.js";
import { createErrorHandler } from "./middleware/error-handler.js";
import { testRedisUrl } from "./test-redis-url.js";

const env = loadApiEnv({
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL:
    process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint",
  REDIS_URL: testRedisUrl(),
  PERSISTENCE_HASH_SECRET:
    process.env.PERSISTENCE_HASH_SECRET ?? "test-persistence-hash-secret-value",
  PORT: "4000",
  LOG_LEVEL: "silent",
});

const logger = createLogger("silent");
const db = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);
const app = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  startWorker: false,
  jobQueue: {
    enqueue: async () => ({ enqueued: true }),
    start: () => undefined,
    stop: async () => undefined,
  } as never,
});

afterAll(async () => {
  await db.close();
  await redis.close();
});

describe("API /health", () => {
  it("returns process health without dependency checks", async () => {
    const response = await request(app).get("/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.service).toBe("agentlint-api");
    expect(response.body.version).toBe("0.1.0");
    expect(typeof response.body.timestamp).toBe("string");
    expect(response.headers["x-request-id"]).toBeTruthy();
  });
});

describe("API /ready", () => {
  it("reflects real postgres and redis connectivity", async () => {
    const response = await request(app).get("/ready");
    expect([200, 503]).toContain(response.status);
    expect(["ready", "not_ready"]).toContain(response.body.status);
    expect(response.body.checks.postgres).toBeDefined();
    expect(response.body.checks.redis).toBeDefined();
    expect(response.body.checks.config).toBeDefined();
    expect(typeof response.body.checks.postgres.ok).toBe("boolean");
    expect(typeof response.body.checks.redis.ok).toBe("boolean");

    // Body must never leak connection strings
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toMatch(/postgresql:\/\//i);
    expect(serialized).not.toMatch(/redis:\/\//i);
    expect(serialized).not.toMatch(/agentlint:agentlint/i);

    if (response.status === 200) {
      expect(response.body.status).toBe("ready");
      expect(response.body.checks.postgres.ok).toBe(true);
      expect(response.body.checks.redis.ok).toBe(true);
    } else {
      expect(response.body.status).toBe("not_ready");
      expect(
        response.body.checks.postgres.ok === false || response.body.checks.redis.ok === false,
      ).toBe(true);
    }
  });
});

describe("error handler", () => {
  it("returns a structured error envelope", async () => {
    const testApp = express();
    testApp.use(requestIdMiddleware);
    testApp.get("/boom", () => {
      throw new HttpError(400, "INVALID_REQUEST", "Bad input", { field: "x" });
    });
    testApp.use(createErrorHandler(logger));

    const response = await request(testApp).get("/boom");
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_REQUEST");
    expect(response.body.meta.requestId).toBeTruthy();
  });
});
