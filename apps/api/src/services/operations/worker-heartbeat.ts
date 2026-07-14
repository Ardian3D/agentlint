/**
 * Worker heartbeat keys in Redis for readiness/ops visibility (Phase 8).
 */

import type { RedisClient } from "../../redis.js";

export const WORKER_HEARTBEAT_PREFIX = "agentlint:worker:heartbeat:";

export type WorkerType = "audit_queue" | "payment_reconcile";

export class WorkerHeartbeat {
  constructor(
    private readonly redis: RedisClient,
    private readonly workerType: WorkerType,
    private readonly instanceId: string,
  ) {}

  key(): string {
    return `${WORKER_HEARTBEAT_PREFIX}${this.workerType}:${this.instanceId}`;
  }

  async beat(extra?: Record<string, unknown>): Promise<void> {
    const payload = JSON.stringify({
      workerType: this.workerType,
      instanceId: this.instanceId,
      at: new Date().toISOString(),
      ...extra,
    });
    await this.redis.client.set(this.key(), payload, "EX", 60);
  }

  static async list(
    redis: RedisClient,
    workerType?: WorkerType,
  ): Promise<Array<{ key: string; payload: Record<string, unknown> }>> {
    const pattern = workerType
      ? `${WORKER_HEARTBEAT_PREFIX}${workerType}:*`
      : `${WORKER_HEARTBEAT_PREFIX}*`;
    const keys = await redis.client.keys(pattern);
    const out: Array<{ key: string; payload: Record<string, unknown> }> = [];
    for (const key of keys.slice(0, 50)) {
      const raw = await redis.client.get(key);
      if (!raw) continue;
      try {
        out.push({ key, payload: JSON.parse(raw) as Record<string, unknown> });
      } catch {
        // skip
      }
    }
    return out;
  }
}
