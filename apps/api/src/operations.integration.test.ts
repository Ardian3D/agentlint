/**
 * Phase 8 operations integration tests.
 * Requires Postgres + Redis (same as other API integration tests).
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { loadApiEnv } from "@agentlint/config";
import { createApp } from "./app.js";
import { createDatabaseClient } from "./db.js";
import { createLogger } from "./logger.js";
import { createRedisClient } from "./redis.js";
import { OperationsService } from "./services/operations/operations-service.js";
import { testRedisUrl } from "./test-redis-url.js";

/** 64-hex strong operator token (32 bytes) for tests */
const OPERATOR_TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

const env = loadApiEnv({
  ...process.env,
  NODE_ENV: "test",
  // Prefer isolated API test DB (same as public-audits / payments integration).
  DATABASE_URL:
    process.env.API_TEST_DATABASE_URL ??
    process.env.TEST_DATABASE_URL ??
    "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_api_test",
  REDIS_URL: testRedisUrl(),
  PERSISTENCE_HASH_SECRET:
    process.env.PERSISTENCE_HASH_SECRET ?? "test-persistence-hash-secret-value",
  PORT: "4000",
  LOG_LEVEL: "silent",
});

const logger = createLogger("silent");
const db = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);

const highLimits = {
  auditCreatePerIp: { namespace: "rl:ops:test:ip", limit: 10_000, windowSeconds: 60 },
  auditCreatePerTarget: { namespace: "rl:ops:test:target", limit: 10_000, windowSeconds: 60 },
  auditCreateGlobalPerMinute: {
    namespace: "rl:ops:test:global",
    limit: 10_000,
    windowSeconds: 60,
  },
  reportRead: { namespace: "rl:ops:test:report", limit: 10_000, windowSeconds: 60 },
  statusPoll: { namespace: "rl:ops:test:status", limit: 10_000, windowSeconds: 60 },
  paymentStatusPoll: { namespace: "rl:ops:test:paystat", limit: 10_000, windowSeconds: 60 },
  paymentVerifyPerIp: { namespace: "rl:ops:test:payver", limit: 10_000, windowSeconds: 60 },
};

const app = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  startWorker: false,
  startPaymentWorker: false,
  operatorToken: OPERATOR_TOKEN,
  operatorLabel: "phase8-test",
  rateLimits: highLimits,
  jobQueue: {
    enqueue: async () => ({ enqueued: true }),
    start: () => undefined,
    stop: async () => undefined,
  } as never,
});

const ops = app.locals.operations as OperationsService;

beforeAll(async () => {
  await ops.init();
  // Reset controls to open for suite
  const c = await ops.getControls({ bypassCache: true });
  await ops.updateControls({
    expectedVersion: c.version,
    patch: {
      acceptNewFreeAudits: true,
      acceptNewPaidAudits: true,
      executeQueuedAudits: true,
      paymentIntakeEnabled: true,
      maintenanceMessage: null,
    },
    operatorLabel: "phase8-test-setup",
  });
});

afterAll(async () => {
  // Restore open controls
  try {
    const c = await ops.getControls({ bypassCache: true });
    await ops.updateControls({
      expectedVersion: c.version,
      patch: {
        acceptNewFreeAudits: true,
        acceptNewPaidAudits: true,
        executeQueuedAudits: true,
        paymentIntakeEnabled: true,
      },
      operatorLabel: "phase8-test-teardown",
    });
  } catch {
    // ignore
  }
  await db.close();
  await redis.close();
});

describe("Phase 8 operator surface", () => {
  it("returns 404 without operator token (anti-enumeration)", async () => {
    const res = await request(app).get("/internal/v1/operations/status");
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toMatch(/operator/i);
  });

  it("returns 404 with wrong token", async () => {
    const res = await request(app)
      .get("/internal/v1/operations/status")
      .set("Authorization", `Bearer ${"z".repeat(32)}`);
    expect(res.status).toBe(404);
  });

  it("returns status with valid token and no-store headers", async () => {
    const res = await request(app)
      .get("/internal/v1/operations/status")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toMatch(/no-store/i);
    expect(res.headers["x-robots-tag"]).toMatch(/noindex/i);
    expect(res.body.data.controls.version).toBeGreaterThanOrEqual(1);
    expect(res.body.data.controls.acceptNewFreeAudits).toBeDefined();
  });

  it("patches controls with CAS and rejects stale version", async () => {
    const status = await request(app)
      .get("/internal/v1/operations/status")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`);
    const version = status.body.data.controls.version as number;

    const ok = await request(app)
      .patch("/internal/v1/operations/controls")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`)
      .send({ expectedVersion: version, acceptNewFreeAudits: false, maintenanceMessage: "paused" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.controls.acceptNewFreeAudits).toBe(false);
    expect(ok.body.data.controls.version).toBe(version + 1);

    const conflict = await request(app)
      .patch("/internal/v1/operations/controls")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`)
      .send({ expectedVersion: version, acceptNewFreeAudits: true });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("VERSION_CONFLICT");

    // restore free intake for later tests
    const v2 = ok.body.data.controls.version as number;
    await request(app)
      .patch("/internal/v1/operations/controls")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`)
      .send({ expectedVersion: v2, acceptNewFreeAudits: true, maintenanceMessage: null });
  });

  it("metrics contain no target URLs or wallet-like high cardinality", async () => {
    const res = await request(app)
      .get("/internal/v1/operations/metrics")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`);
    expect(res.status).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/https?:\/\/[a-z0-9.-]+\//i);
    expect(raw).not.toMatch(/0x[a-fA-F0-9]{40}/);
    expect(raw).not.toMatch(/postgresql:\/\//i);
    expect(res.body.data.audits).toBeDefined();
    expect(res.body.data.queue).toBeDefined();
  });

  it("retention dry-run does not delete and returns plan", async () => {
    const res = await request(app)
      .post("/internal/v1/operations/retention/dry-run")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.data.dryRun).toBe(true);
    expect(res.body.data.candidates).toBeDefined();
    expect(res.body.data.deleted).toBeUndefined();
  });
});

describe("Phase 8 free intake pause", () => {
  it("returns 503 INTAKE_PAUSED without creating audit when free intake off", async () => {
    const c = await ops.getControls({ bypassCache: true });
    const paused = await ops.updateControls({
      expectedVersion: c.version,
      patch: {
        acceptNewFreeAudits: false,
        maintenanceMessage: "Free audits paused for test",
      },
      operatorLabel: "phase8-test",
    });
    expect(paused.ok).toBe(true);

    const res = await request(app)
      .post("/api/v1/audits")
      .set("Idempotency-Key", `ops-pause-${Date.now()}`)
      .send({ targetUrl: "https://example.com" });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("INTAKE_PAUSED");
    expect(res.headers["retry-after"]).toBeTruthy();

    // restore
    if (paused.ok) {
      await ops.updateControls({
        expectedVersion: paused.controls.version,
        patch: { acceptNewFreeAudits: true, maintenanceMessage: null },
        operatorLabel: "phase8-test",
      });
    }
  });
});

describe("Phase 8 denylist", () => {
  it("blocks free create with TARGET_NOT_AVAILABLE", async () => {
    const host = `deny-phase8-${Date.now()}.example`;
    const add = await request(app)
      .post("/internal/v1/operations/denylist")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`)
      .send({
        ruleType: "exact_hostname",
        value: host,
        reasonCode: "TEST_BLOCK",
      });
    expect(add.status).toBe(201);
    const ruleId = add.body.data.rule.id as string;

    const res = await request(app)
      .post("/api/v1/audits")
      .set("Idempotency-Key", `ops-deny-${Date.now()}`)
      .send({ targetUrl: `https://${host}` });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("TARGET_NOT_AVAILABLE");
    // Public body must not expose rule internals
    expect(JSON.stringify(res.body)).not.toMatch(/TEST_BLOCK/);
    expect(JSON.stringify(res.body)).not.toMatch(ruleId);

    await request(app)
      .delete(`/internal/v1/operations/denylist/${ruleId}`)
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`);
  });
});

describe("Phase 8 public surfaces unchanged", () => {
  it("health and ready remain public without operator token", async () => {
    const health = await request(app).get("/health");
    expect(health.status).toBe(200);
    const ready = await request(app).get("/ready");
    expect([200, 503]).toContain(ready.status);
    expect(ready.body.checks.operations).toBeDefined();
    expect(ready.body.checks.operations.operatorSurfaceEnabled).toBe(true);
  });

  it("does not expose public admin or metrics routes", async () => {
    expect((await request(app).get("/admin")).status).toBe(404);
    expect((await request(app).get("/metrics")).status).toBe(404);
    expect((await request(app).get("/api/v1/metrics")).status).toBe(404);
  });
});

describe("Phase 8 economics and retention confirmation", () => {
  it("economics exposes cost-per-completed-audit fields without identities", async () => {
    const res = await request(app)
      .get("/internal/v1/operations/economics")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body.data.disclaimer.testnetPayments).toMatch(/TESTNET ONLY/i);
    expect(res.body.data.ai).toHaveProperty("estimatedCostUsdPerCompletedAudit");
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/0x[a-fA-F0-9]{40}/);
    expect(raw).not.toMatch(/https?:\/\/[a-z0-9.-]+\//i);
  });

  it("audit-costs rows use operationRef not UUID/handle", async () => {
    const res = await request(app)
      .get("/internal/v1/operations/audit-costs")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`);
    expect(res.status).toBe(200);
    const rowsRaw = JSON.stringify(res.body.data.rows);
    expect(rowsRaw).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(rowsRaw).not.toMatch(/publicHandle/i);
    expect(res.body.data.disclaimer.testnetPayments).toMatch(/TESTNET ONLY/i);
  });

  it("retention apply without confirmation is rejected", async () => {
    const res = await request(app)
      .post("/internal/v1/operations/retention/apply")
      .set("Authorization", `Bearer ${OPERATOR_TOKEN}`)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("CONFIRMATION_REQUIRED");
  });

  it("ready reports operational mode and controls loadable", async () => {
    const ready = await request(app).get("/ready");
    expect([200, 503]).toContain(ready.status);
    expect(ready.body.checks.operations.ok).toBe(true);
    expect(ready.body.checks.operations.operationalMode).toBeDefined();
  });

  it("rejects query token on operator routes", async () => {
    const res = await request(app).get(`/internal/v1/operations/status?token=${OPERATOR_TOKEN}`);
    expect(res.status).toBe(404);
  });
});
