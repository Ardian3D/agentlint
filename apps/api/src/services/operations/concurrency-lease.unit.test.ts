/**
 * Distributed concurrency lease tests (shared real Redis).
 * Skip gracefully if Redis is unavailable.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRedisClient } from "../../redis.js";
import { createLogger } from "../../logger.js";
import { testRedisUrl } from "../../test-redis-url.js";
import { ConcurrencyLeaseManager } from "./concurrency-lease.js";

const redisUrl = testRedisUrl();
const logger = createLogger("silent");

describe("ConcurrencyLeaseManager (shared Redis)", () => {
  const redis = createRedisClient(redisUrl);
  const managerA = new ConcurrencyLeaseManager(
    redis,
    "test-hash-secret-phase8-conc",
    logger,
    false,
  );
  const managerB = new ConcurrencyLeaseManager(
    redis,
    "test-hash-secret-phase8-conc",
    logger,
    false,
  );
  const ns = `conc:test:${Date.now()}`;

  beforeAll(async () => {
    const ping = await redis.ping();
    if (!ping.ok) {
      throw new Error("Redis required for concurrency lease tests");
    }
  });

  afterAll(async () => {
    await redis.close();
  });

  it("global limit=1: two acquires from different managers → only one succeeds", async () => {
    const cfg = { namespace: `${ns}:g1`, max: 1, leaseSeconds: 30 };
    const a = await managerA.acquire(cfg);
    const b = await managerB.acquire(cfg);
    expect(a.acquired).toBe(true);
    expect(b.acquired).toBe(false);
    if (a.acquired) await managerA.release(cfg, a.leaseId);
    const c = await managerB.acquire(cfg);
    expect(c.acquired).toBe(true);
    if (c.acquired) await managerB.release(cfg, c.leaseId);
  });

  it("per-host limit=1 on same subject; different subjects may both acquire when max=1 global separate ns", async () => {
    const cfg = { namespace: `${ns}:host`, max: 1, leaseSeconds: 30 };
    const a = await managerA.acquire(cfg, "host-a.example");
    const b = await managerB.acquire(cfg, "host-a.example");
    expect(a.acquired).toBe(true);
    expect(b.acquired).toBe(false);
    const other = await managerB.acquire(cfg, "host-b.example");
    expect(other.acquired).toBe(true);
    if (a.acquired) await managerA.release(cfg, a.leaseId, "host-a.example");
    if (other.acquired) await managerB.release(cfg, other.leaseId, "host-b.example");
  });

  it("release after acquire frees capacity", async () => {
    const cfg = { namespace: `${ns}:rel`, max: 1, leaseSeconds: 30 };
    const a = await managerA.acquire(cfg);
    expect(a.acquired).toBe(true);
    if (a.acquired) await managerA.release(cfg, a.leaseId);
    const b = await managerB.acquire(cfg);
    expect(b.acquired).toBe(true);
    if (b.acquired) await managerB.release(cfg, b.leaseId);
  });

  it("stale lease expires and another worker proceeds", async () => {
    const cfg = { namespace: `${ns}:stale`, max: 1, leaseSeconds: 1 };
    const a = await managerA.acquire(cfg);
    expect(a.acquired).toBe(true);
    await new Promise((r) => setTimeout(r, 1200));
    const b = await managerB.acquire(cfg);
    expect(b.acquired).toBe(true);
    if (b.acquired) await managerB.release(cfg, b.leaseId);
  });

  it("two simultaneous acquires do not exceed capacity", async () => {
    const cfg = { namespace: `${ns}:race`, max: 1, leaseSeconds: 30 };
    const [a, b] = await Promise.all([managerA.acquire(cfg), managerB.acquire(cfg)]);
    const wins = [a, b].filter((x) => x.acquired);
    expect(wins.length).toBe(1);
    if (a.acquired) await managerA.release(cfg, a.leaseId);
    if (b.acquired) await managerB.release(cfg, b.leaseId);
  });

  it("fail-closed when redis unavailable path returns unavailable", async () => {
    const dead = createRedisClient("redis://127.0.0.1:1");
    const m = new ConcurrencyLeaseManager(dead, "x", logger, false);
    const r = await m.acquire({ namespace: `${ns}:dead`, max: 1, leaseSeconds: 5 });
    expect(r.acquired).toBe(false);
    if (!r.acquired) {
      expect(r.unavailable).toBe(true);
    }
    await dead.close().catch(() => undefined);
  });
});
