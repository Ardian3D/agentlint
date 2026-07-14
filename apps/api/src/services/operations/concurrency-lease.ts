/**
 * Redis-backed distributed concurrency permits (Phase 8).
 * Bounded leases; stale-recoverable via TTL. Fail-closed for create/execute paths.
 */

import { randomBytes } from "node:crypto";
import type { RedisClient } from "../../redis.js";
import type { Logger } from "../../logger.js";
import { hashRateLimitSubject } from "../rate-limit.js";

export type ConcurrencyLeaseConfig = {
  /** Redis key prefix namespace, e.g. "conc:global:audit" */
  namespace: string;
  /** Max concurrent holders. */
  max: number;
  /** Lease TTL seconds (must exceed worst-case work duration). */
  leaseSeconds: number;
};

export type ConcurrencyAcquireResult =
  | { acquired: true; leaseId: string; holders: number }
  | { acquired: false; holders: number; retryAfterSeconds: number; unavailable?: boolean };

const RELEASE_LUA = `
local key = KEYS[1]
local leaseId = ARGV[1]
local removed = redis.call('ZREM', key, leaseId)
return removed
`;

const ACQUIRE_LUA = `
local key = KEYS[1]
local leaseId = ARGV[1]
local now = tonumber(ARGV[2])
local ttlMs = tonumber(ARGV[3])
local max = tonumber(ARGV[4])
-- purge expired
redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
local count = redis.call('ZCARD', key)
if count >= max then
  return {0, count}
end
redis.call('ZADD', key, now + ttlMs, leaseId)
redis.call('PEXPIRE', key, ttlMs + 5000)
return {1, count + 1}
`;

export class ConcurrencyLeaseManager {
  constructor(
    private readonly redis: RedisClient,
    private readonly hashSecret: string,
    private readonly logger: Logger,
    private readonly failOpen = false,
  ) {}

  subjectKey(namespace: string, subject: string): string {
    const hash = hashRateLimitSubject(this.hashSecret, subject);
    return `${namespace}:${hash}`;
  }

  async acquire(
    config: ConcurrencyLeaseConfig,
    subject = "global",
  ): Promise<ConcurrencyAcquireResult> {
    const key = this.subjectKey(config.namespace, subject);
    const leaseId = randomBytes(16).toString("base64url");
    const now = Date.now();
    const ttlMs = Math.max(1000, config.leaseSeconds * 1000);

    try {
      const result = (await this.redis.client.eval(
        ACQUIRE_LUA,
        1,
        key,
        leaseId,
        String(now),
        String(ttlMs),
        String(config.max),
      )) as [number, number];

      const ok = Number(result[0]) === 1;
      const holders = Number(result[1]) || 0;
      if (ok) {
        return { acquired: true, leaseId, holders };
      }
      return {
        acquired: false,
        holders,
        retryAfterSeconds: Math.min(config.leaseSeconds, 30),
      };
    } catch (error) {
      this.logger.warn(
        { err: error instanceof Error ? error.name : "redis_error", namespace: config.namespace },
        "Concurrency acquire failed",
      );
      if (this.failOpen) {
        return { acquired: true, leaseId, holders: 0, unavailable: true } as never;
      }
      return {
        acquired: false,
        holders: 0,
        retryAfterSeconds: 15,
        unavailable: true,
      };
    }
  }

  async release(
    config: ConcurrencyLeaseConfig,
    leaseId: string,
    subject = "global",
  ): Promise<void> {
    const key = this.subjectKey(config.namespace, subject);
    try {
      await this.redis.client.eval(RELEASE_LUA, 1, key, leaseId);
    } catch {
      // best effort — lease expires via TTL
    }
  }
}

/** Default Phase 8 concurrency dimensions. */
export const DEFAULT_CONCURRENCY = {
  globalOutbound: {
    namespace: "conc:audit:global",
    max: 10,
    leaseSeconds: 120,
  } satisfies ConcurrencyLeaseConfig,
  perHost: {
    namespace: "conc:audit:host",
    max: 1,
    leaseSeconds: 120,
  } satisfies ConcurrencyLeaseConfig,
};
