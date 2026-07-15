import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import pg from "pg";
import { loadApiEnv } from "@agentlint/config";
import {
  AuditRepository,
  AuditTargetRepository,
  ReportRepository,
  createDatabaseClient,
  hashRequestFingerprint,
  requireSafeTestDatabaseUrl,
} from "@agentlint/database";
import { createApp } from "./app.js";
import { createLogger } from "./logger.js";
import { createRedisClient } from "./redis.js";
import type { AuditJobQueue } from "./services/audit-job-queue.js";
import { testRedisUrl } from "./test-redis-url.js";

/**
 * Isolated DB so package database TRUNCATE on agentlint_test cannot race API tests.
 * Create once: packages/database/scripts/ensure-api-test-db.mjs
 * Migrate: DATABASE_URL=...agentlint_api_test pnpm db:migrate
 */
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

const stubQueue: AuditJobQueue = {
  enqueue: async () => ({ enqueued: true }),
  start: () => undefined,
  stop: async () => undefined,
} as unknown as AuditJobQueue;

/** High limits + unique namespaces so parallel/repeated local runs do not hit 429. */
const testRateLimits = {
  auditCreatePerIp: {
    namespace: `rl:test:audit:create:ip:${process.pid}`,
    limit: 10_000,
    windowSeconds: 3600,
  },
  auditCreatePerTarget: {
    namespace: `rl:test:audit:create:target:${process.pid}`,
    limit: 10_000,
    windowSeconds: 3600,
  },
  reportRead: {
    namespace: `rl:test:report:read:${process.pid}`,
    limit: 10_000,
    windowSeconds: 60,
  },
  statusPoll: {
    namespace: `rl:test:audit:status:${process.pid}`,
    limit: 10_000,
    windowSeconds: 60,
  },
} as const;

const app = createApp({
  env,
  logger,
  db,
  redis,
  version: "0.1.0",
  jobQueue: stubQueue,
  startWorker: false,
  trustProxy: false,
  aiEnabled: false,
  rateLimits: testRateLimits,
});

async function flushRateLimitKeys(): Promise<void> {
  try {
    if (redis.client.status !== "ready") {
      await redis.client.connect().catch(() => undefined);
    }
    // Flush production and test rate-limit namespaces only.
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
  // Schema must already be migrated (see file header comments).
  await redis.client.connect().catch(() => undefined);
  await flushRateLimitKeys();
}, 120_000);

afterAll(async () => {
  await db.close();
  await redis.close();
});

describe("POST /api/v1/audits", () => {
  beforeEach(async () => {
    await flushRateLimitKeys();
  });

  it("accepts a valid public URL and returns 202 with opaque handle", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: "https://example.com/agent" });
    expect(response.status).toBe(202);
    expect(response.body.data.publicHandle).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    expect(response.body.data.status).toBe("processing");
    expect(response.body.data.created).toBe(true);
    expect(response.body.data.statusUrl).toContain(response.body.data.publicHandle);
    expect(response.body.data.reportUrl).toContain(response.body.data.publicHandle);
    expect(JSON.stringify(response.body.data)).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
  });

  it("rejects invalid URL", async () => {
    const response = await request(app).post("/api/v1/audits").send({ targetUrl: "not-a-url" });
    expect(response.status).toBe(400);
  });

  it("rejects credentialed URL", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: "https://user:pass@example.com/" });
    expect([400, 403, 422]).toContain(response.status);
    expect(JSON.stringify(response.body)).not.toMatch(/user:pass/i);
  });

  it("accepts path-only public URL", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: "https://example.com/path" });
    expect(response.status).toBe(202);
    expect(response.body.data.publicHandle).toBeTruthy();
  });

  it("rejects query string including secrets without echoing raw values", async () => {
    const secret = "secret-value-must-never-leak";
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: `https://example.com/path?api_key=${secret}` });
    expect(response.status).toBe(400);
    expect(response.body.error?.code).toBe("PUBLIC_URL_QUERY_NOT_ALLOWED");
    const body = JSON.stringify(response.body);
    expect(body).not.toContain(secret);
    expect(body).not.toContain("api_key=");
  });

  it("rejects non-secret query for MVP consistency", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: "https://example.com/path?foo=bar" });
    expect(response.status).toBe(400);
    expect(response.body.error?.code).toBe("PUBLIC_URL_QUERY_NOT_ALLOWED");
    expect(JSON.stringify(response.body)).not.toContain("foo=bar");
  });

  it("rejects fragment URLs", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: "https://example.com/path#section" });
    expect(response.status).toBe(400);
    expect(response.body.error?.code).toBe("PUBLIC_URL_QUERY_NOT_ALLOWED");
  });

  it("rejects fixtureName field", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: "https://example.com/", fixtureName: "healthy_json" });
    expect(response.status).toBe(400);
  });

  it("rejects unknown fields and report snapshots", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({
        targetUrl: "https://example.com/",
        reportJson: { overallScore: 100 },
      });
    expect(response.status).toBe(400);
  });

  it("rejects AI output injection", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({
        targetUrl: "https://example.com/",
        aiOutput: { executiveSummary: "injected" },
      });
    expect(response.status).toBe(400);
  });

  it("supports idempotency key reuse", async () => {
    const key = `test-idem-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const body = { targetUrl: "https://example.com/idem-agent" };
    const first = await request(app).post("/api/v1/audits").set("Idempotency-Key", key).send(body);
    const second = await request(app).post("/api/v1/audits").set("Idempotency-Key", key).send(body);

    expect([200, 202]).toContain(first.status);
    expect([200, 202]).toContain(second.status);
    expect(first.body.data.publicHandle).toBe(second.body.data.publicHandle);
  }, 15_000);

  it("enforces body size limit", async () => {
    const response = await request(app)
      .post("/api/v1/audits")
      .send({ targetUrl: "https://example.com/", serviceDescription: "x".repeat(50_000) });
    expect([400, 413]).toContain(response.status);
  });
});

describe("GET /api/v1/audits/:publicHandle and reports", () => {
  let publicHandle = "";

  beforeAll(async () => {
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const reports = new ReportRepository(db.db, env.PERSISTENCE_HASH_SECRET);

    const { target } = await targets.createOrGet({
      normalizedUrl: "https://example.com/phase6-report",
      hostname: "example.com",
    });

    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`phase6-${Date.now()}`),
      inputSnapshot: {
        targetUrl: "https://example.com/phase6-report",
        serviceName: "Phase6 Fixture",
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
    });
    publicHandle = audit.publicHandle;

    await audits.markRunning(audit.id);
    await audits.markCompleted(audit.id, {
      overallScore: 99,
      grade: "A",
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
      scoreBreakdown: {
        reliability: 30,
        apiCorrectness: 20,
        securityHygiene: 20,
        agentUsability: 15,
        marketplaceReadiness: 14,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
      limitations: ["Passive public audit only."],
    });

    await reports.finalize({
      auditId: audit.id,
      publicSlug: publicHandle,
      visibility: "unlisted",
      reportSnapshot: {
        schemaVersion: "report-v1",
        auditId: audit.id,
        generatedAt: new Date().toISOString(),
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v1",
        status: "completed",
        overallScore: 99,
        grade: "A",
        scoreBreakdown: {
          reliability: 30,
          apiCorrectness: 20,
          securityHygiene: 20,
          agentUsability: 15,
          marketplaceReadiness: 14,
          capsApplied: [],
          scoreVersion: "score-v1",
        },
        target: {
          hostname: "example.com",
          displayUrl: "https://example.com/phase6-report",
        },
        input: {
          targetUrl: "https://example.com/phase6-report",
          serviceName: "Phase6 Fixture",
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
      },
    });
  }, 30_000);

  it("returns public status by opaque handle with security headers", async () => {
    const response = await request(app).get(`/api/v1/audits/${publicHandle}`);
    expect(response.status).toBe(200);
    expect(response.body.data.publicHandle).toBe(publicHandle);
    expect(response.body.data.status).toBe("completed");
    expect(response.headers["x-robots-tag"]).toMatch(/noindex/i);
    expect(response.headers["cache-control"]).toMatch(/no-store/i);
    expect(response.headers["referrer-policy"]).toMatch(/no-referrer/i);
    expect(response.headers["x-content-type-options"]).toMatch(/nosniff/i);
    // data payload must not expose internal audit UUID (meta.requestId may be a UUID)
    expect(JSON.stringify(response.body.data)).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    );
    expect(response.body.data).not.toHaveProperty("auditId");
    expect(response.body.data).not.toHaveProperty("id");
  });

  it("returns public report without secrets or internal ids", async () => {
    const response = await request(app).get(`/api/v1/reports/${publicHandle}`);
    expect(response.status).toBe(200);
    expect(response.body.data.score.overall).toBe(99);
    expect(response.body.data.score.grade).toBe("A");
    expect(response.body.data.score.deterministic).toBe(true);
    expect(response.headers["x-robots-tag"]).toMatch(/noindex/i);
    expect(response.headers["cache-control"]).toMatch(/no-store/i);
    expect(response.headers["referrer-policy"]).toMatch(/no-referrer/i);
    expect(response.headers["x-content-type-options"]).toMatch(/nosniff/i);
    const body = JSON.stringify(response.body);
    expect(body).not.toMatch(/password|api[_-]?key|authorization/i);
    expect(body).not.toContain("report_json");
    expect(body).not.toMatch(/\?[^=]+=/);
  });

  it("returns 404 for unknown handle", async () => {
    const response = await request(app).get("/api/v1/reports/this-handle-does-not-exist-xx");
    expect(response.status).toBe(404);
  });

  it("returns 404 when internal audit UUID is used as public handle", async () => {
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const { target } = await targets.createOrGet({
      normalizedUrl: "https://example.com/uuid-as-handle",
      hostname: "example.com",
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`uuid-handle-${Date.now()}`),
      inputSnapshot: {
        targetUrl: "https://example.com/uuid-as-handle",
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
    });
    const byUuid = await request(app).get(`/api/v1/reports/${audit.id}`);
    expect(byUuid.status).toBe(404);
    const byHandle = await request(app).get(`/api/v1/audits/${audit.id}`);
    expect(byHandle.status).toBe(404);
  });

  it("wrong opaque handle cannot access report", async () => {
    const response = await request(app).get("/api/v1/reports/wrongHandleNotTheRealOneXX");
    expect(response.status).toBe(404);
  });

  it("denies private reports", async () => {
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const reports = new ReportRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const { target } = await targets.createOrGet({
      normalizedUrl: "https://example.com/private-report",
      hostname: "example.com",
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`priv-${Date.now()}`),
      inputSnapshot: {
        targetUrl: "https://example.com/private-report",
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
    });
    await audits.markRunning(audit.id);
    await audits.markCompleted(audit.id, {
      overallScore: 50,
      grade: "D",
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
      scoreBreakdown: {
        reliability: 10,
        apiCorrectness: 10,
        securityHygiene: 10,
        agentUsability: 10,
        marketplaceReadiness: 10,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
    });
    await reports.finalize({
      auditId: audit.id,
      publicSlug: audit.publicHandle,
      visibility: "private",
      reportSnapshot: {
        schemaVersion: "report-v1",
        auditId: audit.id,
        generatedAt: new Date().toISOString(),
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v1",
        status: "completed",
        overallScore: 50,
        grade: "D",
        scoreBreakdown: {
          reliability: 10,
          apiCorrectness: 10,
          securityHygiene: 10,
          agentUsability: 10,
          marketplaceReadiness: 10,
          capsApplied: [],
          scoreVersion: "score-v1",
        },
        target: {
          hostname: "example.com",
          displayUrl: "https://example.com/private-report",
        },
        input: {
          targetUrl: "https://example.com/private-report",
          requestMethod: "GET",
          requestBodyPresent: false,
          jsonSchemaPresent: false,
          auditMode: "passive_public",
          source: "web",
        },
        findings: [],
        limitations: [],
        metrics: { sampleCount: 1, medianTotalMs: null, p95TotalMs: null },
        aiEnrichment: { status: "skipped" },
        visibility: "private",
      },
    });

    const response = await request(app).get(`/api/v1/reports/${audit.publicHandle}`);
    expect(response.status).toBe(404);
  });
});

describe("rate limit fail-closed create / fail-open read", () => {
  it("Redis unavailable on POST → 503 and no new audit when create limiter fails closed", async () => {
    const failingRedis = {
      client: {
        incr: async () => {
          throw new Error("ECONNREFUSED");
        },
        expire: async () => 1,
        ttl: async () => 60,
      },
    };

    const { RateLimiter } = await import("./services/rate-limit.js");
    const createLimiter = new RateLimiter(
      failingRedis as never,
      env.PERSISTENCE_HASH_SECRET,
      logger,
      false,
    );
    const readLimiter = new RateLimiter(
      failingRedis as never,
      env.PERSISTENCE_HASH_SECRET,
      logger,
      true,
    );

    const { PublicAuditApplicationService } =
      await import("./services/public-audit-application.js");
    const service = new PublicAuditApplicationService({
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      rateLimiter: readLimiter,
      createRateLimiter: createLimiter,
      jobQueue: stubQueue,
      trustProxy: false,
      webBaseUrl: env.WEB_BASE_URL,
      rateLimits: testRateLimits,
    });

    const before = await new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET).countByStatus(
      "pending",
    );

    await expect(
      service.createAudit({
        body: { targetUrl: "https://example.com/redis-down-create" },
        requestId: "test-rl-down",
        req: { headers: {}, ip: "127.0.0.1" },
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: "RATE_LIMIT_UNAVAILABLE" });

    const after = await new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET).countByStatus(
      "pending",
    );
    expect(after).toBe(before);
  });

  it("Redis unavailable on GET status still serves when fail-open", async () => {
    const failingRedis = {
      client: {
        incr: async () => {
          throw new Error("ECONNREFUSED");
        },
      },
    };
    const { RateLimiter } = await import("./services/rate-limit.js");
    const createLimiter = new RateLimiter(
      failingRedis as never,
      env.PERSISTENCE_HASH_SECRET,
      logger,
      false,
    );
    const readLimiter = new RateLimiter(
      failingRedis as never,
      env.PERSISTENCE_HASH_SECRET,
      logger,
      true,
    );
    const { PublicAuditApplicationService } =
      await import("./services/public-audit-application.js");
    const service = new PublicAuditApplicationService({
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      rateLimiter: readLimiter,
      createRateLimiter: createLimiter,
      jobQueue: stubQueue,
      trustProxy: false,
      webBaseUrl: env.WEB_BASE_URL,
      rateLimits: testRateLimits,
    });

    // Seed a completed audit
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const { target } = await targets.createOrGet({
      normalizedUrl: "https://example.com/rl-read-open",
      hostname: "example.com",
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`rl-read-${Date.now()}`),
      inputSnapshot: {
        targetUrl: "https://example.com/rl-read-open",
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
    });

    const status = await service.getStatus(audit.publicHandle, {
      headers: {},
      ip: "127.0.0.1",
    });
    expect(status.publicHandle).toBe(audit.publicHandle);
  });

  it("ignores arbitrary X-Forwarded-For when TRUST_PROXY=false", async () => {
    const { resolveClientIp } = await import("./services/rate-limit.js");
    const ip = resolveClientIp(
      {
        ip: "10.0.0.9",
        headers: { "x-forwarded-for": "1.2.3.4" },
      },
      { trustProxy: false },
    );
    expect(ip).toBe("10.0.0.9");
  });
});

describe("enqueue failure consistency", () => {
  it("returns 503 and does not leave silent permanent pending without job", async () => {
    const failingQueue = {
      enqueue: async () => {
        throw new Error("REDIS_DOWN");
      },
      writeOutbox: async () => {
        throw new Error("OUTBOX_DOWN");
      },
      start: () => undefined,
      stop: async () => undefined,
    } as unknown as AuditJobQueue;

    const { RateLimiter } = await import("./services/rate-limit.js");
    const okRedis = {
      client: {
        store: new Map<string, number>(),
        async incr(key: string) {
          const n = (this.store.get(key) ?? 0) + 1;
          this.store.set(key, n);
          return n;
        },
        async expire() {
          return 1;
        },
        async ttl() {
          return 3600;
        },
      },
    };
    const createLimiter = new RateLimiter(
      okRedis as never,
      env.PERSISTENCE_HASH_SECRET,
      logger,
      false,
    );
    const readLimiter = new RateLimiter(
      okRedis as never,
      env.PERSISTENCE_HASH_SECRET,
      logger,
      true,
    );

    const { PublicAuditApplicationService } =
      await import("./services/public-audit-application.js");
    const service = new PublicAuditApplicationService({
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      rateLimiter: readLimiter,
      createRateLimiter: createLimiter,
      jobQueue: failingQueue,
      trustProxy: false,
      webBaseUrl: env.WEB_BASE_URL,
      rateLimits: testRateLimits,
    });

    const key = `enqueue-fail-${Date.now()}`;
    await expect(
      service.createAudit({
        body: { targetUrl: "https://example.com/enqueue-fail-path" },
        idempotencyKey: key,
        requestId: "req-enqueue-fail",
        req: { headers: {}, ip: "127.0.0.1" },
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: "QUEUE_UNAVAILABLE" });

    // Same idempotency key must not create another audit (reuses rejected/terminal row).
    const second = await service.createAudit({
      body: { targetUrl: "https://example.com/enqueue-fail-path" },
      idempotencyKey: key,
      requestId: "req-enqueue-fail-2",
      req: { headers: {}, ip: "127.0.0.1" },
    });
    expect(second.statusCode).toBe(200);
    expect(second.body.data.created).toBe(false);
    expect(["failed", "rejected", "timed_out", "completed"]).toContain(
      second.body.data.auditStatus,
    );
  });
});
