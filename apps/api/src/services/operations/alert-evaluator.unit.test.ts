import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRedisClient } from "../../redis.js";
import { createLogger } from "../../logger.js";
import { createDatabaseClient } from "../../db.js";
import { OperationsService } from "./operations-service.js";
import { AlertEvaluator, validateAlertThresholds } from "./alert-evaluator.js";
import { testRedisUrl } from "../../test-redis-url.js";

const redisUrl = testRedisUrl();
const dbUrl =
  process.env.API_TEST_DATABASE_URL ??
  process.env.TEST_DATABASE_URL ??
  "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_api_test";

describe("AlertEvaluator", () => {
  const redis = createRedisClient(redisUrl);
  const db = createDatabaseClient(dbUrl);
  const logger = createLogger("silent");
  const operations = new OperationsService({ db, logger });

  beforeAll(async () => {
    await operations.init();
  });

  afterAll(async () => {
    await db.close();
    await redis.close();
  });

  it("validates thresholds", () => {
    expect(() => validateAlertThresholds({ cooldownSeconds: 10 })).toThrow();
    expect(validateAlertThresholds({ queueDepthPending: 5 }).queueDepthPending).toBe(5);
  });

  it("threshold below → no queue depth alert; high threshold path is safe", async () => {
    const evalr = new AlertEvaluator({
      db,
      redis,
      logger,
      operations,
      thresholds: {
        queueDepthPending: 1_000_000,
        cooldownSeconds: 60,
        settledWithoutAuditCount: 1_000_000,
        manualReviewCount: 1_000_000,
        ssrfBlockSurgeCount: 1_000_000,
        auditFailureMinSample: 1_000_000,
        aiFailureMinSample: 1_000_000,
      },
    });
    const r = await evalr.evaluate();
    expect(r.fired.find((f) => f.alertType === "QUEUE_DEPTH")).toBeUndefined();
    const raw = JSON.stringify(r);
    expect(raw).not.toMatch(/Bearer /);
    expect(raw).not.toMatch(/0x[a-fA-F0-9]{40}/);
    expect(raw).not.toMatch(/postgresql:\/\//i);
  });

  it("deduplicates alerts across two evaluator instances (shared Redis)", async () => {
    const thresholds = {
      queueDepthPending: 0, // always fire if any pending OR force via settledWithoutAudit
      settledWithoutAuditCount: 0,
      manualReviewCount: 0,
      ssrfBlockSurgeCount: 0,
      cooldownSeconds: 120,
      auditFailureMinSample: 1_000_000,
      aiFailureMinSample: 1_000_000,
      oldestQueuedJobAgeSeconds: 1_000_000,
      settlementPendingAgeSeconds: 1_000_000,
      workerHeartbeatStaleSeconds: 1_000_000,
    };
    // Use SETTLED_WITHOUT_AUDIT with count 0 threshold only if rows exist — instead force QUEUE by injecting key
    const client = redis.client;
    const { AUDIT_JOB_PENDING_KEY } = await import("../audit-job-queue.js");
    const key = AUDIT_JOB_PENDING_KEY;
    await client.lpush(key, JSON.stringify({ enqueuedAt: new Date(0).toISOString() }));

    const a = new AlertEvaluator({
      db,
      redis,
      logger,
      operations,
      thresholds: { ...thresholds, queueDepthPending: 1 },
    });
    const b = new AlertEvaluator({
      db,
      redis,
      logger,
      operations,
      thresholds: { ...thresholds, queueDepthPending: 1 },
    });

    const r1 = await a.evaluate();
    const r2 = await b.evaluate();
    const fired1 = r1.fired.filter((f) => f.alertType === "QUEUE_DEPTH").length;
    const fired2 = r2.fired.filter((f) => f.alertType === "QUEUE_DEPTH").length;
    // First may fire; second should be cooldown skip (or both see candidate but only one fires)
    expect(fired1 + fired2).toBeLessThanOrEqual(1);
    if (fired1 === 1) {
      expect(r2.skippedDueToCooldown).toContain("QUEUE_DEPTH");
    }
    await client.lpop(key);
  });
});
