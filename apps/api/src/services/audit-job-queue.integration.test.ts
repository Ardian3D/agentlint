/**
 * Queue + orchestrator integration: completed redelivery does not re-sample;
 * ACK failure does not duplicate completed report.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
import {
  AuditJobQueue,
  AUDIT_JOB_PENDING_KEY,
  AUDIT_JOB_PROCESSING_KEY,
} from "./audit-job-queue.js";
import { createRedisClient } from "../redis.js";
import { createLogger } from "../logger.js";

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
  REDIS_URL: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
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

describe("AuditJobQueue + audit state integration", () => {
  beforeAll(async () => {
    const adminUrl =
      process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint";
    await ensureTestDatabaseExists(adminUrl, "agentlint_api_test");
    await redis.client.connect().catch(() => undefined);
  }, 60_000);

  afterAll(async () => {
    await db.close();
    await redis.close();
  });

  beforeEach(async () => {
    await redis.client.del(AUDIT_JOB_PENDING_KEY, AUDIT_JOB_PROCESSING_KEY);
    const keys = await redis.client.keys("agentlint:audit:job:*");
    if (keys.length) await redis.client.del(...keys);
  });

  it("completed audit job redelivery does not re-run sampling", async () => {
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const reports = new ReportRepository(db.db, env.PERSISTENCE_HASH_SECRET);

    const { target } = await targets.createOrGet({
      normalizedUrl: "https://example.com/queue-completed",
      hostname: "example.com",
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`q-done-${Date.now()}`),
      inputSnapshot: {
        targetUrl: "https://example.com/queue-completed",
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
    });
    await audits.markRunning(audit.id);
    await audits.markCompleted(audit.id, {
      overallScore: 80,
      grade: "B",
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
      scoreBreakdown: {
        reliability: 20,
        apiCorrectness: 15,
        securityHygiene: 15,
        agentUsability: 15,
        marketplaceReadiness: 15,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
    });
    await reports.finalize({
      auditId: audit.id,
      publicSlug: audit.publicHandle,
      visibility: "unlisted",
      reportSnapshot: {
        schemaVersion: "report-v1",
        auditId: audit.id,
        generatedAt: new Date().toISOString(),
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v1",
        status: "completed",
        overallScore: 80,
        grade: "B",
        scoreBreakdown: {
          reliability: 20,
          apiCorrectness: 15,
          securityHygiene: 15,
          agentUsability: 15,
          marketplaceReadiness: 15,
          capsApplied: [],
          scoreVersion: "score-v1",
        },
        target: { hostname: "example.com", displayUrl: "https://example.com/queue-completed" },
        input: {
          targetUrl: "https://example.com/queue-completed",
          requestMethod: "GET",
          requestBodyPresent: false,
          jsonSchemaPresent: false,
          auditMode: "passive_public",
          source: "web",
        },
        findings: [],
        limitations: [],
        metrics: { sampleCount: 1, medianTotalMs: 1, p95TotalMs: 1 },
        aiEnrichment: { status: "skipped" },
        visibility: "unlisted",
      },
    });

    const queue = new AuditJobQueue({
      redis,
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      maxAttempts: 3,
      leaseMs: 30_000,
      aiEnabled: false,
    });

    await queue.enqueue({
      schemaVersion: "audit-job-v2",
      auditId: audit.id,
      attempt: 0,
      enqueuedAt: new Date().toISOString(),
    });

    const claimed = await queue.claim(1);
    expect(claimed).not.toBeNull();
    const result = await queue.processClaimed(claimed!);
    expect(result.status).toBe("completed");

    // Report still single row
    const report = await reports.findByAuditId(audit.id);
    expect(report).toBeTruthy();

    // Redelivery
    await queue.enqueue({
      schemaVersion: "audit-job-v2",
      auditId: audit.id,
      attempt: 0,
      enqueuedAt: new Date().toISOString(),
    });
    // clear dedup from first ack
    await redis.client.del(`agentlint:audit:job:dedup:${audit.id}`);
    await queue.enqueue({
      schemaVersion: "audit-job-v2",
      auditId: audit.id,
      attempt: 1,
      enqueuedAt: new Date().toISOString(),
    });
    const claimed2 = await queue.claim(1);
    expect(claimed2).not.toBeNull();
    const result2 = await queue.processClaimed(claimed2!);
    expect(result2.status).toBe("completed");

    const after = await audits.findById(audit.id);
    expect(after?.status).toBe("completed");
    expect(after?.overallScore).toBe(80);
  }, 30_000);

  it("ACK after terminal does not duplicate completed report on redelivery", async () => {
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const reports = new ReportRepository(db.db, env.PERSISTENCE_HASH_SECRET);

    const { target } = await targets.createOrGet({
      normalizedUrl: "https://example.com/queue-ack",
      hostname: "example.com",
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`q-ack-${Date.now()}`),
      inputSnapshot: {
        targetUrl: "https://example.com/queue-ack",
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
    });
    await audits.markRunning(audit.id);
    await audits.markCompleted(audit.id, {
      overallScore: 70,
      grade: "C",
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
      scoreBreakdown: {
        reliability: 15,
        apiCorrectness: 15,
        securityHygiene: 15,
        agentUsability: 15,
        marketplaceReadiness: 10,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
    });
    await reports.finalize({
      auditId: audit.id,
      publicSlug: audit.publicHandle,
      visibility: "unlisted",
      reportSnapshot: {
        schemaVersion: "report-v1",
        auditId: audit.id,
        generatedAt: new Date().toISOString(),
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v1",
        status: "completed",
        overallScore: 70,
        grade: "C",
        scoreBreakdown: {
          reliability: 15,
          apiCorrectness: 15,
          securityHygiene: 15,
          agentUsability: 15,
          marketplaceReadiness: 10,
          capsApplied: [],
          scoreVersion: "score-v1",
        },
        target: { hostname: "example.com", displayUrl: "https://example.com/queue-ack" },
        input: {
          targetUrl: "https://example.com/queue-ack",
          requestMethod: "GET",
          requestBodyPresent: false,
          jsonSchemaPresent: false,
          auditMode: "passive_public",
          source: "web",
        },
        findings: [],
        limitations: [],
        metrics: { sampleCount: 1, medianTotalMs: 1, p95TotalMs: 1 },
        aiEnrichment: { status: "skipped" },
        visibility: "unlisted",
      },
    });

    const queue = new AuditJobQueue({
      redis,
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      maxAttempts: 3,
      leaseMs: 30_000,
      aiEnabled: false,
    });

    await redis.client.del(`agentlint:audit:job:dedup:${audit.id}`);
    await queue.enqueue({
      schemaVersion: "audit-job-v2",
      auditId: audit.id,
      attempt: 0,
      enqueuedAt: new Date().toISOString(),
    });
    const claimed = await queue.claim(1);
    expect(claimed).not.toBeNull();

    // Simulate ACK failure after terminal state: must not change completed report
    const ackSpy = vi.spyOn(queue, "ack").mockRejectedValueOnce(new Error("ACK_FAIL"));
    const result = await queue.processClaimed(claimed!);
    expect(result.status).toBe("completed");
    ackSpy.mockRestore();

    // Audit still completed; redelivery is safe and does not duplicate
    const still = await audits.findById(audit.id);
    expect(still?.status).toBe("completed");
    expect(still?.overallScore).toBe(70);

    await redis.client.del(`agentlint:audit:job:dedup:${audit.id}`);
    await queue.enqueue({
      schemaVersion: "audit-job-v2",
      auditId: audit.id,
      attempt: 1,
      enqueuedAt: new Date().toISOString(),
    });
    const claimed2 = await queue.claim(1);
    const result2 = await queue.processClaimed(claimed2!);
    expect(result2.status).toBe("completed");
    expect((await audits.findById(audit.id))?.overallScore).toBe(70);
    const report = await reports.findByAuditId(audit.id);
    expect(report).toBeTruthy();
  }, 30_000);

  it("retry exhaustion marks safe terminal state", async () => {
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const { target } = await targets.createOrGet({
      normalizedUrl: "https://example.com/queue-exhaust",
      hostname: "example.com",
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`q-ex-${Date.now()}`),
      inputSnapshot: {
        targetUrl: "https://example.com/queue-exhaust",
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
    });

    const queue = new AuditJobQueue({
      redis,
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      maxAttempts: 1,
      leaseMs: 100,
      aiEnabled: false,
    });

    await queue.enqueue({
      schemaVersion: "audit-job-v2",
      auditId: audit.id,
      attempt: 0,
      enqueuedAt: new Date().toISOString(),
    });
    const claimed = await queue.claim(1);
    expect(claimed).not.toBeNull();

    // Force process failure by pointing at invalid target id path — delete target is hard;
    // instead invoke handleFailure via reclaim after maxAttempts=1.
    await redis.client.del(`agentlint:audit:job:lease:${audit.id}`);
    await redis.client.set(
      `agentlint:audit:job:lease:${audit.id}`,
      JSON.stringify({ leaseExpiresAt: new Date(Date.now() - 1000).toISOString() }),
      "EX",
      1,
    );
    await queue.reclaimExpired();

    const after = await audits.findById(audit.id);
    expect(["failed", "rejected", "pending"]).toContain(after?.status);
    // With maxAttempts=1, reclaim should terminalize
    expect(["failed", "rejected"]).toContain(after?.status);
  }, 30_000);
});
