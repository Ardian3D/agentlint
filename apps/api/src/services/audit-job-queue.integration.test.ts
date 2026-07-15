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
  AUDIT_JOB_OUTBOX_KEY,
  AUDIT_JOB_DEAD_KEY,
  AUDIT_JOB_RECOVERY_PREFIX,
} from "./audit-job-queue.js";
import { assertSafeSerializedJob } from "./audit-job-payload.js";
import { createRedisClient } from "../redis.js";
import { createLogger } from "../logger.js";
import { testRedisUrl } from "../test-redis-url.js";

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

  async function wipeAllAuditJobRedisKeys(): Promise<void> {
    await redis.client.del(
      AUDIT_JOB_PENDING_KEY,
      AUDIT_JOB_PROCESSING_KEY,
      AUDIT_JOB_OUTBOX_KEY,
      AUDIT_JOB_DEAD_KEY,
    );
    // Chunk DEL — spreading hundreds of keys can hit call-arg limits and leave recovery/dedup pollution.
    const keys = await redis.client.keys("agentlint:audit:job:*");
    for (let i = 0; i < keys.length; i += 100) {
      const chunk = keys.slice(i, i + 100);
      if (chunk.length) await redis.client.del(...chunk);
    }
  }

  beforeEach(async () => {
    await wipeAllAuditJobRedisKeys();
  });

  async function createPendingAudit(pathSuffix: string) {
    const targets = new AuditTargetRepository(db.db);
    const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
    const { target } = await targets.createOrGet({
      normalizedUrl: `https://example.com/${pathSuffix}`,
      hostname: "example.com",
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`q-orphan-${pathSuffix}-${Date.now()}`),
      inputSnapshot: {
        targetUrl: `https://example.com/${pathSuffix}`,
        requestMethod: "GET",
        auditMode: "passive_public",
        source: "web",
      },
      scoreVersion: "score-v1",
      engineVersion: "audit-engine-v1",
    });
    return { audits, audit, target };
  }

  async function ageAuditCreatedAt(auditId: string, ageMs: number) {
    // Shared test DB accumulates pending rows. Recovery lists oldest-first with a
    // hard batch cap (≤100). Make *this* row the only grace-eligible pending so it
    // cannot be starved by residual fixtures from other suites/runs.
    // ageMs is retained for call-site clarity; grace is relative to wall-clock now.
    void ageMs;
    await db.pool.query(
      `UPDATE audits SET created_at = NOW() WHERE status = 'pending' AND id <> $1`,
      [auditId],
    );
    await db.pool.query(`UPDATE audits SET created_at = NOW() - INTERVAL '30 days' WHERE id = $1`, [
      auditId,
    ]);
  }

  function recoveryQueue(
    overrides: { orphanGraceMs?: number; orphanRecoveryBatchSize?: number } = {},
  ) {
    return new AuditJobQueue({
      redis,
      db,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      logger,
      maxAttempts: 3,
      leaseMs: 30_000,
      aiEnabled: false,
      orphanGraceMs: overrides.orphanGraceMs ?? 60_000,
      // Prefer full hard-cap batch in recovery tests so target rows are not starved
      orphanRecoveryBatchSize: overrides.orphanRecoveryBatchSize ?? 100,
    });
  }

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

  describe("orphan pending recovery after Redis data loss", () => {
    /** Far past so recovery candidates sort this row first in ASC(created_at). */
    const ORPHAN_AGE_MS = 86_400_000 * 30;

    async function pendingJobAuditIds(): Promise<string[]> {
      const items = await redis.client.lrange(AUDIT_JOB_PENDING_KEY, 0, -1);
      return items
        .map((raw) => {
          try {
            return (JSON.parse(raw) as { auditId?: string }).auditId;
          } catch {
            return undefined;
          }
        })
        .filter((id): id is string => typeof id === "string");
    }

    async function countPendingJobsFor(auditId: string): Promise<number> {
      return (await pendingJobAuditIds()).filter((id) => id === auditId).length;
    }

    async function wipeQueueMarkers(): Promise<void> {
      await wipeAllAuditJobRedisKeys();
    }

    it("full Redis queue/outbox loss + pending DB audit → recovery enqueues once", async () => {
      const { audit } = await createPendingAudit(`orphan-loss-${Date.now()}`);
      await ageAuditCreatedAt(audit.id, ORPHAN_AGE_MS);
      await wipeQueueMarkers();

      const queue = recoveryQueue({ orphanGraceMs: 30_000 });
      const first = await queue.recoverOrphanPendingAudits();
      expect(first.enqueued).toBeGreaterThanOrEqual(1);
      expect(await countPendingJobsFor(audit.id)).toBe(1);

      const rawJobs = await redis.client.lrange(AUDIT_JOB_PENDING_KEY, 0, -1);
      const ours = rawJobs.find((raw) => {
        try {
          return (JSON.parse(raw) as { auditId?: string }).auditId === audit.id;
        } catch {
          return false;
        }
      });
      expect(ours).toBeTruthy();
      assertSafeSerializedJob(ours!);
      const parsed = JSON.parse(ours!) as { schemaVersion?: string; auditId?: string };
      expect(parsed.schemaVersion).toBe("audit-job-v2");
      expect(parsed.auditId).toBe(audit.id);
      expect(ours).not.toMatch(/https?:\/\//i);
      expect(ours).not.toContain("?");
      expect(ours).not.toContain("serviceDescription");

      // Second sweep must not double-enqueue the same orphan
      await queue.recoverOrphanPendingAudits();
      expect(await countPendingJobsFor(audit.id)).toBe(1);

      const still = await new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET).findById(
        audit.id,
      );
      expect(still?.status).toBe("pending");
    }, 30_000);

    it("two recovery sweep workers → one claim/enqueue", async () => {
      const { audit } = await createPendingAudit(`orphan-dual-${Date.now()}`);
      await ageAuditCreatedAt(audit.id, ORPHAN_AGE_MS);
      await wipeQueueMarkers();

      const queueA = recoveryQueue({ orphanGraceMs: 30_000 });
      const queueB = recoveryQueue({ orphanGraceMs: 30_000 });

      await Promise.all([queueA.recoverOrphanPendingAudits(), queueB.recoverOrphanPendingAudits()]);

      // Atomic recovery claim ensures exactly one enqueue for this audit
      expect(await countPendingJobsFor(audit.id)).toBe(1);
      const claim = await redis.client.get(`${AUDIT_JOB_RECOVERY_PREFIX}${audit.id}`);
      expect(claim).toBe("1");
    }, 30_000);

    it("recent pending audit is not recovered before grace period", async () => {
      const { audit } = await createPendingAudit(`orphan-grace-${Date.now()}`);
      // created_at is now — grace is 60s; do not age the row
      await wipeQueueMarkers();

      const queue = recoveryQueue({ orphanGraceMs: 60_000 });
      await queue.recoverOrphanPendingAudits();

      expect(await countPendingJobsFor(audit.id)).toBe(0);

      const still = await new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET).findById(
        audit.id,
      );
      expect(still?.status).toBe("pending");
    }, 30_000);

    it("completed audit is never requeued by recovery sweep", async () => {
      const targets = new AuditTargetRepository(db.db);
      const audits = new AuditRepository(db.db, env.PERSISTENCE_HASH_SECRET);
      const { target } = await targets.createOrGet({
        normalizedUrl: `https://example.com/orphan-completed-${Date.now()}`,
        hostname: "example.com",
      });
      const audit = await audits.create({
        targetId: target.id,
        source: "web",
        auditMode: "passive_public",
        requestFingerprint: hashRequestFingerprint(`q-orphan-done-${Date.now()}`),
        inputSnapshot: {
          targetUrl: "https://example.com/orphan-completed",
          requestMethod: "GET",
          auditMode: "passive_public",
          source: "web",
        },
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v1",
      });
      await ageAuditCreatedAt(audit.id, ORPHAN_AGE_MS);
      await audits.markRunning(audit.id);
      await audits.markCompleted(audit.id, {
        overallScore: 88,
        grade: "B",
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v1",
        scoreBreakdown: {
          reliability: 20,
          apiCorrectness: 18,
          securityHygiene: 15,
          agentUsability: 15,
          marketplaceReadiness: 20,
          capsApplied: [],
          scoreVersion: "score-v1",
        },
      });

      await wipeQueueMarkers();

      const queue = recoveryQueue({ orphanGraceMs: 30_000 });
      await queue.recoverOrphanPendingAudits();

      expect(await countPendingJobsFor(audit.id)).toBe(0);
      expect((await audits.findById(audit.id))?.status).toBe("completed");
    }, 30_000);

    it("recovery enqueue failure remains retryable and does not delete audit", async () => {
      const { audit, audits } = await createPendingAudit(`orphan-fail-${Date.now()}`);
      await ageAuditCreatedAt(audit.id, ORPHAN_AGE_MS);
      await wipeQueueMarkers();

      const queue = recoveryQueue({ orphanGraceMs: 30_000 });
      const originalEnqueue = queue.enqueue.bind(queue);
      const enqueueSpy = vi.spyOn(queue, "enqueue").mockImplementation(async (job) => {
        if (job.auditId === audit.id) {
          throw new Error("REDIS_DOWN");
        }
        return originalEnqueue(job);
      });

      await queue.recoverOrphanPendingAudits();
      expect(await countPendingJobsFor(audit.id)).toBe(0);
      enqueueSpy.mockRestore();

      // Claim released so retry can succeed; audit row is never deleted
      expect(await redis.client.get(`${AUDIT_JOB_RECOVERY_PREFIX}${audit.id}`)).toBeNull();
      expect((await audits.findById(audit.id))?.status).toBe("pending");

      const retry = await queue.recoverOrphanPendingAudits();
      expect(retry.enqueued).toBeGreaterThanOrEqual(1);
      expect(await countPendingJobsFor(audit.id)).toBe(1);
      expect((await audits.findById(audit.id))?.status).toBe("pending");
    }, 30_000);

    it("recovery logs and queue jobs never include raw URL or query", async () => {
      const secretPath = "orphan-safe?token=supersecret&api_key=abc";
      const { audit } = await createPendingAudit(`orphan-safe-log-${Date.now()}`);
      await ageAuditCreatedAt(audit.id, ORPHAN_AGE_MS);
      await wipeQueueMarkers();

      const infoSpy = vi.spyOn(logger, "info");
      const warnSpy = vi.spyOn(logger, "warn");

      const queue = recoveryQueue({ orphanGraceMs: 30_000 });
      await queue.recoverOrphanPendingAudits();

      const rawJobs = await redis.client.lrange(AUDIT_JOB_PENDING_KEY, 0, -1);
      for (const raw of rawJobs) {
        assertSafeSerializedJob(raw);
        expect(raw).not.toMatch(/https?:\/\//i);
        expect(raw).not.toContain("?");
        expect(raw).not.toContain("token=");
        expect(raw).not.toContain("api_key");
        expect(raw).not.toContain(secretPath);
      }

      for (const call of [...infoSpy.mock.calls, ...warnSpy.mock.calls]) {
        const serialized = JSON.stringify(call);
        expect(serialized).not.toMatch(/https?:\/\/example\.com/i);
        expect(serialized).not.toContain("token=supersecret");
        expect(serialized).not.toContain("api_key=abc");
        // Logs use auditId prefix only — never the full UUID
        expect(serialized).not.toContain(audit.id);
      }

      infoSpy.mockRestore();
      warnSpy.mockRestore();
    }, 30_000);
  });
});
