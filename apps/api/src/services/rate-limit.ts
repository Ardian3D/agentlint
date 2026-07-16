/**
 * Redis-backed rate limiting with hashed keys (no long-term raw IP storage).
 *
 * Split failure policy (Phase 6 closure):
 * - Audit creation: fail-closed when Redis is unavailable (HTTP 503).
 * - Status/report reads: may fail-open when documented (default true for read limiter).
 */

import { createHash } from "node:crypto";
import type { RedisClient } from "../redis.js";
import type { Logger } from "../logger.js";

export type RateLimitConfig = {
  /** Max requests in the window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
  /** Key namespace, e.g. "audit:create:ip". */
  namespace: string;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
  /** Seconds until retry when blocked. */
  retryAfterSeconds: number;
  /** True when Redis was unavailable during the check. */
  unavailable?: boolean;
};

export type RateLimitConstants = {
  auditCreatePerIp: RateLimitConfig;
  auditCreatePerTarget: RateLimitConfig;
  /** Global new audits per minute (free + paid prepare). Fail-closed. */
  auditCreateGlobalPerMinute?: RateLimitConfig;
  reportRead: RateLimitConfig;
  statusPoll: RateLimitConfig;
  /** Payment status restoration polls (GET /asp/v1/payments/:id/status). */
  paymentStatusPoll?: RateLimitConfig;
  /** Paid verification attempts (POST /asp/v1/audit with PAYMENT-SIGNATURE). */
  paymentVerifyPerIp?: RateLimitConfig;
  /** Free A2MCP marketplace audits (POST /asp/v1/okx-audit) — synchronous, so stricter than create. */
  okxAuditPerIp?: RateLimitConfig;
};

/** Product defaults — overridable via env in future phases. */
export const DEFAULT_RATE_LIMITS: RateLimitConstants = {
  auditCreatePerIp: {
    namespace: "rl:audit:create:ip",
    limit: 10,
    windowSeconds: 3600,
  },
  auditCreatePerTarget: {
    namespace: "rl:audit:create:target",
    limit: 5,
    windowSeconds: 3600,
  },
  auditCreateGlobalPerMinute: {
    namespace: "rl:audit:create:global",
    limit: 60,
    windowSeconds: 60,
  },
  reportRead: {
    namespace: "rl:report:read",
    limit: 120,
    windowSeconds: 60,
  },
  statusPoll: {
    namespace: "rl:audit:status",
    limit: 60,
    windowSeconds: 60,
  },
  paymentStatusPoll: {
    namespace: "rl:payment:status",
    limit: 60,
    windowSeconds: 60,
  },
  paymentVerifyPerIp: {
    namespace: "rl:payment:verify:ip",
    limit: 30,
    windowSeconds: 60,
  },
  okxAuditPerIp: {
    namespace: "rl:okx:audit:ip",
    limit: 8,
    windowSeconds: 3600,
  },
};

/** Hash abuse keys so raw IPs are not stored long-term in Redis. */
export function hashRateLimitSubject(secret: string, subject: string): string {
  return createHash("sha256").update(`${secret}|${subject}`).digest("hex").slice(0, 32);
}

export class RateLimiter {
  constructor(
    private readonly redis: RedisClient,
    private readonly hashSecret: string,
    private readonly logger: Logger,
    /**
     * When true, Redis errors allow the request (fail-open).
     * When false, Redis errors deny the request (fail-closed) with unavailable=true.
     */
    private readonly failOpen = true,
  ) {}

  async check(config: RateLimitConfig, subject: string): Promise<RateLimitResult> {
    const subjectHash = hashRateLimitSubject(this.hashSecret, subject);
    const key = `${config.namespace}:${subjectHash}`;

    try {
      const client = this.redis.client;
      const count = await client.incr(key);
      if (count === 1) {
        await client.expire(key, config.windowSeconds);
      }
      const ttl = await client.ttl(key);
      const resetSeconds = ttl > 0 ? ttl : config.windowSeconds;
      const allowed = count <= config.limit;
      return {
        allowed,
        limit: config.limit,
        remaining: Math.max(0, config.limit - count),
        resetSeconds,
        retryAfterSeconds: allowed ? 0 : resetSeconds,
        unavailable: false,
      };
    } catch (error) {
      // Safe structured warning only — never include Redis connection strings or raw subjects.
      this.logger.warn(
        { err: error instanceof Error ? error.name : "redis_error", namespace: config.namespace },
        "Rate limit check failed",
      );
      if (this.failOpen) {
        return {
          allowed: true,
          limit: config.limit,
          remaining: config.limit,
          resetSeconds: config.windowSeconds,
          retryAfterSeconds: 0,
          unavailable: true,
        };
      }
      return {
        allowed: false,
        limit: config.limit,
        remaining: 0,
        resetSeconds: config.windowSeconds,
        retryAfterSeconds: Math.min(config.windowSeconds, 30),
        unavailable: true,
      };
    }
  }
}

/**
 * Resolve client IP only from trusted proxy configuration.
 * Do not trust arbitrary X-Forwarded-For when not behind a trusted proxy.
 */
export function resolveClientIp(
  req: {
    ip?: string;
    socket?: { remoteAddress?: string };
    headers: Record<string, string | string[] | undefined>;
  },
  options: { trustProxy: boolean },
): string {
  if (options.trustProxy) {
    const forwarded = req.headers["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) {
      // First hop is the original client when reverse proxy appends
      const first = forwarded.split(",")[0]?.trim();
      if (first) return first;
    }
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}
