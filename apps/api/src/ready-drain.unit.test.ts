import { describe, expect, it } from "vitest";
import express from "express";
import request from "supertest";
import { createReadyRouter } from "./routes/ready.js";
import { ProcessLifecycle } from "./lifecycle.js";
import type { ApiEnv } from "@agentlint/config";

const env = {
  NODE_ENV: "test",
  APP_ENV: "test",
  PORT: 4000,
  LOG_LEVEL: "silent",
  DATABASE_URL: "postgresql://example.invalid/db",
  REDIS_URL: "redis://example.invalid:6379",
  PERSISTENCE_HASH_SECRET: "test-persistence-hash-secret-value",
  WEB_BASE_URL: "http://localhost:3000",
  API_BASE_URL: "http://localhost:4000",
  CORS_ORIGINS: "http://localhost:3000",
  REPORT_PUBLIC_BASE_URL: "http://localhost:3000/reports",
} as unknown as ApiEnv;

describe("ready during drain", () => {
  it("returns 503 not_ready without probing dependencies when draining", async () => {
    const life = new ProcessLifecycle();
    life.markRunning();
    life.beginDrain();

    let dbPing = 0;
    let redisPing = 0;
    const app = express();
    app.use(
      createReadyRouter({
        env,
        db: {
          ping: async () => {
            dbPing += 1;
            return { ok: true };
          },
        } as never,
        redis: {
          ping: async () => {
            redisPing += 1;
            return { ok: true };
          },
        } as never,
        isProcessReady: () => life.isReady(),
      }),
    );

    const response = await request(app).get("/ready");
    expect(response.status).toBe(503);
    expect(response.body.status).toBe("not_ready");
    expect(response.body.checks.process.ok).toBe(false);
    expect(response.body.checks.process.detail).toBe("draining_or_starting");
    expect(dbPing).toBe(0);
    expect(redisPing).toBe(0);

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toMatch(/postgresql:\/\//i);
    expect(serialized).not.toMatch(/redis:\/\//i);
    expect(serialized).not.toMatch(/PERSISTENCE_HASH/i);
  });

  it("allows dependency checks when process is ready", async () => {
    const life = new ProcessLifecycle();
    life.markRunning();
    const app = express();
    app.use(
      createReadyRouter({
        env,
        db: {
          ping: async () => ({ ok: true }),
        } as never,
        redis: {
          ping: async () => ({ ok: true }),
        } as never,
        isProcessReady: () => life.isReady(),
      }),
    );

    const response = await request(app).get("/ready");
    // May be 200 or 503 depending on config status; process check must be ok
    expect(response.body.checks.process.ok).toBe(true);
    expect(response.body.checks.process.detail).toBe("running");
  });
});
