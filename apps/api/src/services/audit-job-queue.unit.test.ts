/**
 * Durable queue claim / ack / recovery tests (Redis list + lease).
 * Requires local Redis (docker compose).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuditJobQueue,
  AUDIT_JOB_DEAD_KEY,
  AUDIT_JOB_PENDING_KEY,
  AUDIT_JOB_PROCESSING_KEY,
  AUDIT_JOB_LEASE_PREFIX,
  AUDIT_JOB_DEDUP_PREFIX,
} from "./audit-job-queue.js";
import {
  assertSafeSerializedJob,
  serializeAuditJobPayload,
  type AuditJobPayload,
} from "./audit-job-payload.js";
import { createRedisClient } from "../redis.js";
import { createLogger } from "../logger.js";
import { testRedisUrl } from "../test-redis-url.js";

const redisUrl = testRedisUrl();
const logger = createLogger("silent");

function sampleJob(overrides: Partial<AuditJobPayload> = {}): AuditJobPayload {
  return {
    schemaVersion: "audit-job-v2",
    auditId: overrides.auditId ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    attempt: overrides.attempt ?? 0,
    enqueuedAt: overrides.enqueuedAt ?? new Date().toISOString(),
    requestId: overrides.requestId,
  };
}

describe("AuditJobQueue durable claim/ack/lease", () => {
  const redis = createRedisClient(redisUrl);
  let queue: AuditJobQueue;

  beforeAll(async () => {
    await redis.client.connect().catch(() => undefined);
  }, 30_000);

  afterAll(async () => {
    await redis.close();
  });

  beforeEach(async () => {
    await redis.client.del(
      AUDIT_JOB_PENDING_KEY,
      AUDIT_JOB_PROCESSING_KEY,
      AUDIT_JOB_DEAD_KEY,
      "agentlint:audit:jobs:outbox",
    );
    const keys = await redis.client.keys("agentlint:audit:job:*");
    if (keys.length) await redis.client.del(...keys);

    queue = new AuditJobQueue({
      redis,
      db: { db: {} } as never,
      hashSecret: "test-persistence-hash-secret-value",
      logger,
      maxAttempts: 2,
      leaseMs: 200,
      recoveryIntervalMs: 60_000,
      aiEnabled: false,
    });
  });

  it("enqueues safe payload without URL/query/credentials", async () => {
    const job = sampleJob();
    const result = await queue.enqueue(job);
    expect(result.enqueued).toBe(true);
    const raw = await redis.client.lindex(AUDIT_JOB_PENDING_KEY, 0);
    expect(raw).toBeTruthy();
    assertSafeSerializedJob(raw!);
    expect(raw).not.toMatch(/https?:\/\//i);
    expect(raw).not.toContain("serviceDescription");
    expect(raw).not.toContain("api_key");
  });

  it("normal job → claim → ack removes from processing", async () => {
    await queue.enqueue(sampleJob({ auditId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }));
    const claimed = await queue.claim(1);
    expect(claimed).not.toBeNull();
    expect(claimed!.claimToken).toBeTruthy();
    expect(claimed!.leaseExpiresAt).toBeTruthy();

    const processing = await redis.client.llen(AUDIT_JOB_PROCESSING_KEY);
    expect(processing).toBeGreaterThanOrEqual(1);

    await queue.ack(claimed!);
    expect(await redis.client.llen(AUDIT_JOB_PROCESSING_KEY)).toBe(0);
    expect(await redis.client.get(`${AUDIT_JOB_LEASE_PREFIX}${claimed!.auditId}`)).toBeNull();
  });

  it("worker crash after claim → lease expires → second worker reclaims", async () => {
    const auditId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    await queue.enqueue(sampleJob({ auditId }));
    const first = await queue.claim(1);
    expect(first).not.toBeNull();

    // Simulate crash: leave job in processing, wait for lease to expire
    await new Promise((r) => setTimeout(r, 250));
    const reclaimed = await queue.reclaimExpired();
    expect(reclaimed).toBeGreaterThanOrEqual(1);

    const second = await queue.claim(1);
    expect(second).not.toBeNull();
    expect(second!.auditId).toBe(auditId);
    expect(second!.attempt).toBeGreaterThanOrEqual(1);
  }, 15_000);

  it("two workers claim same pending job → one winner", async () => {
    const auditId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    await queue.enqueue(sampleJob({ auditId }));

    const [a, b] = await Promise.all([queue.claim(1), queue.claim(1)]);
    const winners = [a, b].filter(Boolean);
    expect(winners.length).toBe(1);
    expect(winners[0]!.auditId).toBe(auditId);
  });

  it("failed attempt retries only to configured limit then dead-letters", async () => {
    const auditId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    // maxAttempts = 2 → attempts 0 then 1, then dead
    await queue.enqueue(sampleJob({ auditId, attempt: 0 }));

    const c1 = await queue.claim(1);
    expect(c1).not.toBeNull();
    // Force failure path via private handleFailure by simulating reclaim after max
    await redis.client.del(`${AUDIT_JOB_LEASE_PREFIX}${auditId}`);
    // Mark lease expired immediately
    await redis.client.set(
      `${AUDIT_JOB_LEASE_PREFIX}${auditId}`,
      JSON.stringify({ leaseExpiresAt: new Date(Date.now() - 1000).toISOString() }),
      "EX",
      1,
    );
    await queue.reclaimExpired();

    // attempt 1 requeued
    const c2 = await queue.claim(1);
    expect(c2?.attempt).toBe(1);
    await redis.client.del(`${AUDIT_JOB_LEASE_PREFIX}${auditId}`);
    await redis.client.set(
      `${AUDIT_JOB_LEASE_PREFIX}${auditId}`,
      JSON.stringify({ leaseExpiresAt: new Date(Date.now() - 1000).toISOString() }),
      "EX",
      1,
    );
    // Stub markAuditTerminalFailed by letting reclaim run without DB
    const markSpy = vi
      .spyOn(
        queue as unknown as { markAuditTerminalFailed: () => Promise<void> },
        "markAuditTerminalFailed",
      )
      .mockResolvedValue(undefined);

    await queue.reclaimExpired();
    expect(await redis.client.llen(AUDIT_JOB_DEAD_KEY)).toBeGreaterThanOrEqual(1);
    markSpy.mockRestore();
  }, 15_000);

  it("dedup prevents double enqueue for same auditId", async () => {
    const job = sampleJob({ auditId: "ffffffff-ffff-4fff-8fff-ffffffffffff" });
    expect((await queue.enqueue(job)).enqueued).toBe(true);
    expect((await queue.enqueue(job)).enqueued).toBe(false);
    expect(await redis.client.llen(AUDIT_JOB_PENDING_KEY)).toBe(1);
  });

  it("outbox drain re-enqueues exactly once", async () => {
    const job = sampleJob({ auditId: "12121212-1212-4121-8121-121212121212" });
    await queue.writeOutbox(job);
    const drained = await queue.drainOutbox();
    expect(drained).toBe(1);
    expect(await redis.client.llen(AUDIT_JOB_PENDING_KEY)).toBe(1);
    // second drain is empty
    expect(await queue.drainOutbox()).toBe(0);
  });

  it("serialized processing entry has no raw user input", async () => {
    const job = sampleJob();
    const serialized = serializeAuditJobPayload(job);
    expect(serialized).not.toMatch(/http/i);
    expect(serialized).not.toContain("description");
    await redis.client.lpush(AUDIT_JOB_PENDING_KEY, serialized);
    // clear dedup so enqueue path not needed
    await redis.client.del(`${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`);
  });
});
