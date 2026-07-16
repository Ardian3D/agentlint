/**
 * Integration tests for the free A2MCP marketplace endpoint POST /asp/v1/okx-audit.
 *
 * Uses the isolated API test database + Redis (same harness as
 * public-audits.integration.test.ts). No live network to audit targets:
 * a worker-like stub queue executes the real structural target guard
 * (parseTargetUrl + validateHostnamePolicy — no DNS) and then persists the
 * same terminal states the production AuditJobQueue worker would persist.
 * DNS/redirect SSRF behavior itself is covered by packages/audit-engine tests.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import pg from "pg";
import { loadApiEnv } from "@agentlint/config";
import {
  AuditRepository,
  ReportRepository,
  createDatabaseClient,
  requireSafeTestDatabaseUrl,
} from "@agentlint/database";
import {
  TargetSafetyError,
  parseTargetUrl,
  validateHostnamePolicy,
} from "@agentlint/audit-engine";
import { createApp } from "./app.js";
import { createLogger } from "./logger.js";
import { createRedisClient } from "./redis.js";
import type { AuditJobQueue } from "./services/audit-job-queue.js";
import type { AuditJobPayload } from "./services/audit-job-payload.js";
import { testRedisUrl } from "./test-redis-url.js";

const API_TEST_DB_URL =
  process.env.API_TEST_DATABASE_URL ??
  "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_api_test";

async function ensureTestDatabaseExists(adminUrl: string, testDbName: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
  try {
    const exists = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [testDbName]);
    if (exists.rowCount === 0) {
      await pool.query(`CREATE DATABASE ${testDbName}`);
    }
  } finally {
    await pool.end();
  }
}

const testUrl = requireSafeTestDatabaseUrl(API_TEST_DB_URL);

const env = loadApiEnv({
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: testUrl,
  REDIS_URL: testRedisUrl(),
  PERSISTENCE_HASH_SECRET:
    process.env.PERSISTENCE_HASH_SECRET ?? "test-persistence-hash-secret-value",
  PORT: "4000",
  LOG_LEVEL: "silent",
  WEB_BASE_URL: "http://localhost:3000",
  CORS_ORIGINS: "http://localhost:3000",
});

const logger = createLogger("silent");
const db = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const audits = () => new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
const reports = () => new ReportRepository(db.db, env.PERSISTENCE_HASH_SECRET);

/** Persist the same completed state the production worker persists (offline fixture). */
async function completeAuditLikeWorker(auditId: string): Promise<void> {
  const repoA = audits();
  const audit = await repoA.findById(auditId);
  if (!audit) throw new Error("audit row missing in worker stub");
  const displayUrl = audit.inputSnapshot.targetUrl;
  const hostname = new URL(displayUrl).hostname;
  const breakdown = {
    reliability: 30,
    apiCorrectness: 20,
    securityHygiene: 20,
    agentUsability: 15,
    marketplaceReadiness: 14,
    capsApplied: [],
    scoreVersion: "score-v1",
  };
  await repoA.markRunning(auditId);
  await repoA.markCompleted(auditId, {
    overallScore: 99,
    grade: "A",
    scoreVersion: "score-v1",
    engineVersion: "audit-engine-v1",
    scoreBreakdown: breakdown,
    limitations: ["Passive public audit only."],
  });
  await reports().finalize({
    auditId,
    publicSlug: audit.publicHandle,
    visibility: "unlisted",
    reportSnapshot: {
      schemaVersion: "report-v1",
      auditId,
      generatedAt: new Date().toISOString(),
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
      status: "completed",
      overallScore: 99,
      grade: "A",
      scoreBreakdown: breakdown,
      target: { hostname, displayUrl },
      input: {
        targetUrl: displayUrl,
        requestMethod: "GET",
        requestBodyPresent: false,
        jsonSchemaPresent: false,
        auditMode: "passive_public",
        source: "web",
      },
      findings: [],
      limitations: ["Passive public audit only."],
      metrics: { sampleCount: 1, medianTotalMs: 10, p95TotalMs: 10 },
      aiEnrichment: { status: "skipped" },
      visibility: "unlisted",
      endpointOutcome: "success",
      readinessVerdict: "ready",
      initialHttpStatus: 200,
      finalHttpStatus: 200,
      redirectCount: 0,
      outcomeReasonCode: "HTTP_200",
    },
  });
}

/**
 * Worker-like queue: real structural target guard (no DNS), then terminal
 * persistence exactly like the production worker's outcomes.
 * "/redirects-to-private" simulates the engine's redirect SSRF guard verdict.
 */
const workerLikeQueue: AuditJobQueue = {
  enqueue: async (job: AuditJobPayload) => {
    const repoA = audits();
    const audit = await repoA.findById(job.auditId);
    if (!audit) return { enqueued: true };
    const url = audit.inputSnapshot.targetUrl;
    try {
      validateHostnamePolicy(
        parseTargetUrl(url, { allowedPorts: [80, 443], allowIpLiterals: false }),
      );
    } catch (error) {
      const code = error instanceof TargetSafetyError ? error.code : "TARGET_BLOCKED";
      await repoA.markFailed(job.auditId, { status: "rejected", errorCode: code });
      return { enqueued: true };
    }
    if (new URL(url).pathname.startsWith("/redirects-to-private")) {
      await repoA.markRunning(job.auditId);
      await repoA.markFailed(job.auditId, {
        status: "failed",
        errorCode: "TARGET_RESOLVES_TO_PRIVATE_ADDRESS",
      });
      return { enqueued: true };
    }
    if (new URL(url).pathname.startsWith("/always-fails")) {
      await repoA.markRunning(job.auditId);
      await repoA.markFailed(job.auditId, { status: "failed", errorCode: "TARGET_UNREACHABLE" });
      return { enqueued: true };
    }
    await completeAuditLikeWorker(job.auditId);
    return { enqueued: true };
  },
  start: () => undefined,
  stop: async () => undefined,
} as unknown as AuditJobQueue;

/** Queue that never executes — exercises the bounded wait timeout. */
const stalledQueue: AuditJobQueue = {
  enqueue: async () => ({ enqueued: true }),
  start: () => undefined,
  stop: async () => undefined,
} as unknown as AuditJobQueue;

function testRateLimits(tag: string, okxLimit = 10_000) {
  return {
    auditCreatePerIp: {
      namespace: `rl:test:okx:${tag}:create:ip:${process.pid}`,
      limit: 10_000,
      windowSeconds: 3600,
    },
    auditCreatePerTarget: {
      namespace: `rl:test:okx:${tag}:create:target:${process.pid}`,
      limit: 10_000,
      windowSeconds: 3600,
    },
    auditCreateGlobalPerMinute: {
      namespace: `rl:test:okx:${tag}:create:global:${process.pid}`,
      limit: 10_000,
      windowSeconds: 60,
    },
    reportRead: {
      namespace: `rl:test:okx:${tag}:report:read:${process.pid}`,
      limit: 10_000,
      windowSeconds: 60,
    },
    statusPoll: {
      namespace: `rl:test:okx:${tag}:audit:status:${process.pid}`,
      limit: 10_000,
      windowSeconds: 60,
    },
    okxAuditPerIp: {
      namespace: `rl:test:okx:${tag}:okx:ip:${process.pid}`,
      limit: okxLimit,
      windowSeconds: 3600,
    },
  } as const;
}

const app = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  jobQueue: workerLikeQueue,
  startWorker: false,
  trustProxy: false,
  aiEnabled: false,
  rateLimits: testRateLimits("main"),
  okxAudit: { completionWaitMs: 20_000, pollIntervalMs: 50 },
});

const timeoutApp = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  jobQueue: stalledQueue,
  startWorker: false,
  trustProxy: false,
  aiEnabled: false,
  rateLimits: testRateLimits("timeout"),
  okxAudit: { completionWaitMs: 1_000, pollIntervalMs: 50 },
});

const limitedApp = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  jobQueue: workerLikeQueue,
  startWorker: false,
  trustProxy: false,
  aiEnabled: false,
  rateLimits: testRateLimits("limited", 1),
  okxAudit: { completionWaitMs: 20_000, pollIntervalMs: 50 },
});

async function flushRateLimitKeys(): Promise<void> {
  try {
    if (redis.client.status !== "ready") {
      await redis.client.connect().catch(() => undefined);
    }
    const keys = await redis.client.keys("rl:*");
    if (keys.length > 0) await redis.client.del(...keys);
  } catch {
    // ignore when redis is unavailable in CI isolation
  }
}

beforeAll(async () => {
  const adminUrl =
    process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint";
  await ensureTestDatabaseExists(adminUrl, "agentlint_api_test");
  await redis.client.connect().catch(() => undefined);
  await flushRateLimitKeys();
}, 120_000);

afterAll(async () => {
  await db.close();
  await redis.close();
});

describe("POST /asp/v1/okx-audit (free A2MCP)", () => {
  beforeEach(async () => {
    await flushRateLimitKeys();
  });

  it("returns the completed deterministic audit with HTTP 200 — no key, no payment, no polling", async () => {
    // Deliberately: no Idempotency-Key header, no PAYMENT-SIGNATURE, no wallet material.
    const response = await request(app)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://example.com" });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("completed");
    expect(response.body.service).toBe("AgentLint");
    expect(response.body.target.hostname).toBe("example.com");
    // Deterministic result fields
    expect(response.body.result.score).toBe(99);
    expect(response.body.result.grade).toBe("A");
    expect(response.body.result.deterministic).toBe(true);
    expect(response.body.result.readinessVerdict).toBe("ready");
    expect(response.body.result.endpointOutcome.finalHttpStatus).toBe(200);
    expect(Array.isArray(response.body.result.findings)).toBe(true);
    expect(response.body.result.limitations.length).toBeGreaterThan(0);
    expect(response.body.result.publicHandle).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    expect(response.body.result.reportUrl).toContain(
      `/reports/${response.body.result.publicHandle}`,
    );
    // No x402 challenge artifacts
    expect(response.headers["payment-required"]).toBeUndefined();
    expect(response.headers["payment-response"]).toBeUndefined();
    // Safety headers
    expect(response.headers["cache-control"]).toMatch(/no-store/i);
    expect(response.headers["x-robots-tag"]).toMatch(/noindex/i);
    // No internal UUIDs, payment data, or secret material anywhere on the wire
    // (meta.requestId is excluded — it may be a UUID by design elsewhere; here assert whole body)
    const wire = JSON.stringify({ ...response.body, meta: undefined });
    expect(wire).not.toMatch(UUID_RE);
    expect(wire).not.toMatch(
      /paymentProof|requirementId|payTo|recipient|OPERATOR_TOKEN|api[_-]?key|authorization|postgresql:/i,
    );
  });

  it("rejects malformed URLs with a stable 400 error", async () => {
    const response = await request(app)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "not-a-url" });
    expect(response.status).toBe(400);
    expect(["INVALID_REQUEST", "PUBLIC_URL_INVALID", "INVALID_TARGET_URL"]).toContain(
      response.body.error.code,
    );
  });

  it("rejects invalid request bodies (missing/unknown fields) with 400", async () => {
    for (const body of [{}, { targetUrl: "https://example.com", serviceName: "x" }]) {
      const response = await request(app).post("/asp/v1/okx-audit").send(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body.error.code).toBe("INVALID_REQUEST");
    }
  });

  it("rejects private IPv4 literals with 403 (existing SSRF policy)", async () => {
    for (const targetUrl of ["http://127.0.0.1/", "http://10.0.0.8/", "http://192.168.1.1/"]) {
      const response = await request(app).post("/asp/v1/okx-audit").send({ targetUrl });
      expect(response.status, targetUrl).toBe(403);
      expect(response.body.error.code).toBe("TARGET_PRIVATE_NETWORK");
    }
  });

  it("rejects private IPv6 literals with 403", async () => {
    for (const targetUrl of ["https://[::1]/", "https://[fd00::1]/", "https://[fe80::1]/"]) {
      const response = await request(app).post("/asp/v1/okx-audit").send({ targetUrl });
      expect(response.status, targetUrl).toBe(403);
      expect(response.body.error.code).toBe("TARGET_PRIVATE_NETWORK");
    }
  });

  it("rejects localhost via the real hostname policy (worker path) with a stable 403", async () => {
    const response = await request(app)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://localhost/" });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("TARGET_BLOCKED");
    expect(response.body.error.details.reason).toBe("TARGET_HOST_NOT_ALLOWED");
    // meta.requestId is a request UUID by design; data/error must carry no internal UUIDs.
    expect(JSON.stringify({ ...response.body, meta: undefined })).not.toMatch(UUID_RE);
  });

  it("rejects URLs with forbidden query parameters under current policy", async () => {
    const response = await request(app)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://example.com/?apiKey=x" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("PUBLIC_URL_QUERY_NOT_ALLOWED");
    // Never echo the raw query/credential material back
    expect(JSON.stringify(response.body)).not.toContain("apiKey=x");
  });

  it("rejects URLs with embedded credentials", async () => {
    const response = await request(app)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://user:pass@example.com/" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("PUBLIC_URL_CREDENTIALS_NOT_ALLOWED");
    expect(JSON.stringify(response.body)).not.toContain("user:pass");
  });

  it("surfaces a redirect-to-private engine verdict as a stable non-200 error", async () => {
    const response = await request(app)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://example.com/redirects-to-private" });
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("AUDIT_FAILED");
    expect(response.body.error.details.reason).toBe("TARGET_RESOLVES_TO_PRIVATE_ADDRESS");
    expect(JSON.stringify({ ...response.body, meta: undefined })).not.toMatch(UUID_RE);
  });

  it("surfaces audit execution failure as a stable 502 error", async () => {
    const response = await request(app)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://example.com/always-fails" });
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("AUDIT_FAILED");
    expect(response.body.error.details.reason).toBe("TARGET_UNREACHABLE");
  });

  it("returns 504 AUDIT_TIMEOUT when the audit cannot complete in the wait window", async () => {
    const response = await request(timeoutApp)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://example.com/never-completes" });
    expect(response.status).toBe(504);
    expect(response.body.error.code).toBe("AUDIT_TIMEOUT");
    // No internal job state / UUID leaks to the marketplace caller
    // (meta.requestId is a request UUID by design and excluded)
    const timeoutWire = JSON.stringify({ ...response.body, meta: undefined });
    expect(timeoutWire).not.toMatch(UUID_RE);
    expect(timeoutWire).not.toMatch(/publicHandle|auditId|queue/i);
  }, 15_000);

  it("rate limits by client IP with a stable 429 error", async () => {
    const first = await request(limitedApp)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://example.com" });
    expect(first.status).toBe(200);

    const second = await request(limitedApp)
      .post("/asp/v1/okx-audit")
      .send({ targetUrl: "https://example.com" });
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe("RATE_LIMITED");
    expect(second.headers["retry-after"]).toBeDefined();
  }, 30_000);

  it("keeps POST /asp/v1/audit (paid x402) behavior unchanged", async () => {
    // Paid mode is off in this test env: paid endpoint fails closed exactly as before.
    const paid = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", `okx-regression-${Date.now()}`)
      .send({ targetUrl: "https://example.com" });
    expect(paid.status).toBe(503);
    expect(paid.body.error.code).toBe("PAYMENT_DISABLED");

    // Paid endpoint still requires Idempotency-Key semantics (checked after enable gate),
    // while the free marketplace endpoint never does — proven by the 200 test above.
    const paidNoKey = await request(app).post("/asp/v1/audit").send({ targetUrl: "https://example.com" });
    expect(paidNoKey.status).toBe(503);
    expect(paidNoKey.body.error.code).toBe("PAYMENT_DISABLED");
  });
});
