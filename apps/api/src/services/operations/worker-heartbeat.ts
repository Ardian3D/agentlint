/**
 * Worker heartbeat keys in Redis for readiness/ops visibility (Phase 8).
 * Safe payload only: workerType + instanceId + timestamp (no secrets/hostnames).
 */

import type { RedisClient } from "../../redis.js";

export const WORKER_HEARTBEAT_PREFIX = "agentlint:worker:heartbeat:";

export type WorkerType =
  | "audit_queue"
  | "payment_reconciliation"
  | "settled_audit_recovery"
  | "audit_orphan_recovery"
  | "alert_evaluator"
  | "retention_run";

export type HeartbeatPayload = {
  workerType: WorkerType;
  instanceId: string;
  at: string;
};

export class WorkerHeartbeat {
  constructor(
    private readonly redis: RedisClient,
    private readonly workerType: WorkerType,
    private readonly instanceId: string,
    /** TTL seconds (bounded). Default 60. */
    private readonly ttlSeconds = 60,
  ) {}

  key(): string {
    return `${WORKER_HEARTBEAT_PREFIX}${this.workerType}:${this.instanceId}`;
  }

  async beat(extra?: Record<string, unknown>): Promise<void> {
    // Strip any accidental sensitive keys from extra
    const safeExtra: Record<string, unknown> = {};
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (/token|secret|password|authorization|url|wallet|signature/i.test(k)) continue;
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
          safeExtra[k] = v;
        }
      }
    }
    const payload = JSON.stringify({
      workerType: this.workerType,
      instanceId: this.instanceId.slice(0, 32),
      at: new Date().toISOString(),
      ...safeExtra,
    });
    await this.redis.client.set(this.key(), payload, "EX", this.ttlSeconds);
  }

  static async list(
    redis: RedisClient,
    workerType?: WorkerType,
  ): Promise<Array<{ key: string; payload: HeartbeatPayload; stale: boolean; ageMs: number }>> {
    const pattern = workerType
      ? `${WORKER_HEARTBEAT_PREFIX}${workerType}:*`
      : `${WORKER_HEARTBEAT_PREFIX}*`;
    const keys = await redis.client.keys(pattern);
    const out: Array<{
      key: string;
      payload: HeartbeatPayload;
      stale: boolean;
      ageMs: number;
    }> = [];
    const now = Date.now();
    for (const key of keys.slice(0, 100)) {
      const raw = await redis.client.get(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as HeartbeatPayload;
        const at = Date.parse(parsed.at);
        const ageMs = Number.isFinite(at) ? Math.max(0, now - at) : Number.POSITIVE_INFINITY;
        // Stale if older than 90s (TTL 60 + grace)
        const stale = ageMs > 90_000;
        out.push({
          key: key.replace(WORKER_HEARTBEAT_PREFIX, ""),
          payload: {
            workerType: parsed.workerType,
            instanceId: String(parsed.instanceId ?? "").slice(0, 32),
            at: parsed.at,
          },
          stale,
          ageMs: Number.isFinite(ageMs) ? ageMs : -1,
        });
      } catch {
        // skip
      }
    }
    return out;
  }
}
