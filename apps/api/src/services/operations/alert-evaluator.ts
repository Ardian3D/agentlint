/**
 * Vendor-neutral operational alert evaluation (Phase 8 closure).
 * Structured safe logs + operator events; Redis cooldown/dedup across instances.
 * Failure never throws into public request paths when called with try/catch.
 */

import type { DatabaseClient } from "@agentlint/database";
import type { RedisClient } from "../../redis.js";
import type { Logger } from "../../logger.js";
import type { OperationsService } from "./operations-service.js";
import { WorkerHeartbeat, type WorkerType } from "./worker-heartbeat.js";
import {
  AUDIT_JOB_PENDING_KEY,
  AUDIT_JOB_PROCESSING_KEY,
  AUDIT_JOB_DEAD_KEY,
} from "../audit-job-queue.js";
import { sql } from "drizzle-orm";
import { audits, paymentIntents, aiEnrichments } from "@agentlint/database";

export type AlertThresholds = {
  queueDepthPending: number;
  oldestQueuedJobAgeSeconds: number;
  auditFailureRatePercent: number;
  auditFailureMinSample: number;
  ssrfBlockSurgeCount: number;
  settlementPendingAgeSeconds: number;
  manualReviewCount: number;
  settledWithoutAuditCount: number;
  aiFailureRatePercent: number;
  aiFailureMinSample: number;
  workerHeartbeatStaleSeconds: number;
  retentionFailure: boolean;
  cooldownSeconds: number;
};

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  queueDepthPending: 100,
  oldestQueuedJobAgeSeconds: 600,
  auditFailureRatePercent: 50,
  auditFailureMinSample: 10,
  ssrfBlockSurgeCount: 20,
  settlementPendingAgeSeconds: 900,
  manualReviewCount: 5,
  settledWithoutAuditCount: 3,
  aiFailureRatePercent: 50,
  aiFailureMinSample: 5,
  workerHeartbeatStaleSeconds: 120,
  retentionFailure: true,
  cooldownSeconds: 300,
};

export type AlertType =
  | "QUEUE_DEPTH"
  | "OLDEST_JOB_AGE"
  | "AUDIT_FAILURE_RATE"
  | "SSRF_BLOCK_SURGE"
  | "SETTLEMENT_PENDING_AGE"
  | "MANUAL_REVIEW_COUNT"
  | "SETTLED_WITHOUT_AUDIT"
  | "AI_FAILURE_RATE"
  | "WORKER_HEARTBEAT_STALE"
  | "RETENTION_FAILURE";

export type ActiveAlert = {
  alertType: AlertType;
  code: string;
  severity: "warning" | "critical";
  value: number;
  threshold: number;
  at: string;
};

export type AlertEvaluationResult = {
  evaluatedAt: string;
  fired: ActiveAlert[];
  resolved: AlertType[];
  skippedDueToCooldown: AlertType[];
  activeCounts: Record<string, number>;
};

const ALERT_DEDUP_PREFIX = "agentlint:alert:dedup:";
const ALERT_ACTIVE_PREFIX = "agentlint:alert:active:";

export function validateAlertThresholds(t: Partial<AlertThresholds>): AlertThresholds {
  const merged = { ...DEFAULT_ALERT_THRESHOLDS, ...t };
  for (const [k, v] of Object.entries(merged)) {
    if (k === "retentionFailure") continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      throw new Error(`Invalid alert threshold: ${k}`);
    }
  }
  if (merged.cooldownSeconds < 30) {
    throw new Error("Invalid alert threshold: cooldownSeconds must be >= 30");
  }
  return merged;
}

export class AlertEvaluator {
  private readonly thresholds: AlertThresholds;

  constructor(
    private readonly deps: {
      db: DatabaseClient;
      redis: RedisClient;
      logger: Logger;
      operations: OperationsService;
      thresholds?: Partial<AlertThresholds>;
      /** Optional retention last-failure flag set by retention service */
      lastRetentionFailed?: () => boolean;
    },
  ) {
    this.thresholds = validateAlertThresholds(deps.thresholds ?? {});
  }

  getThresholds(): AlertThresholds {
    return { ...this.thresholds };
  }

  /**
   * Evaluate all alert conditions. Safe for multi-instance via Redis SET NX EX.
   */
  async evaluate(): Promise<AlertEvaluationResult> {
    const fired: ActiveAlert[] = [];
    const resolved: AlertType[] = [];
    const skippedDueToCooldown: AlertType[] = [];
    const candidates: ActiveAlert[] = [];

    try {
      await this.collectCandidates(candidates);
    } catch (error) {
      this.deps.logger.warn(
        {
          event: "alert_evaluate_error",
          err: error instanceof Error ? error.name : "error",
        },
        "Alert evaluation candidate collection failed",
      );
      return {
        evaluatedAt: new Date().toISOString(),
        fired: [],
        resolved: [],
        skippedDueToCooldown: [],
        activeCounts: {},
      };
    }

    const activeTypes = new Set(candidates.map((c) => c.alertType));

    for (const c of candidates) {
      try {
        const allowed = await this.tryFire(c);
        if (allowed === "fired") fired.push(c);
        else if (allowed === "cooldown") skippedDueToCooldown.push(c.alertType);
      } catch {
        // never crash
      }
    }

    // Resolve previously active alerts that are no longer candidates
    for (const type of Object.keys(DEFAULT_ALERT_THRESHOLDS) as never[]) {
      void type;
    }
    const allTypes: AlertType[] = [
      "QUEUE_DEPTH",
      "OLDEST_JOB_AGE",
      "AUDIT_FAILURE_RATE",
      "SSRF_BLOCK_SURGE",
      "SETTLEMENT_PENDING_AGE",
      "MANUAL_REVIEW_COUNT",
      "SETTLED_WITHOUT_AUDIT",
      "AI_FAILURE_RATE",
      "WORKER_HEARTBEAT_STALE",
      "RETENTION_FAILURE",
    ];
    for (const t of allTypes) {
      if (activeTypes.has(t)) continue;
      try {
        const wasActive = await this.deps.redis.client.get(`${ALERT_ACTIVE_PREFIX}${t}`);
        if (wasActive) {
          await this.deps.redis.client.del(`${ALERT_ACTIVE_PREFIX}${t}`);
          // resolve once (SET NX short key)
          const resolveKey = `${ALERT_DEDUP_PREFIX}resolve:${t}`;
          const set = await this.deps.redis.client.set(
            resolveKey,
            "1",
            "EX",
            this.thresholds.cooldownSeconds,
            "NX",
          );
          if (set === "OK") {
            resolved.push(t);
            this.deps.logger.info(
              { event: "alert_resolved", alertType: t },
              "Operational alert resolved",
            );
            await this.deps.operations.appendOperatorEvent({
              eventType: "alert_resolved",
              operatorLabel: "system",
              objectType: "alert",
              afterState: { alertType: t },
              result: "ok",
            });
          }
        }
      } catch {
        // ignore
      }
    }

    const activeCounts: Record<string, number> = {};
    for (const c of candidates) {
      activeCounts[c.alertType] = (activeCounts[c.alertType] ?? 0) + 1;
    }

    return {
      evaluatedAt: new Date().toISOString(),
      fired,
      resolved,
      skippedDueToCooldown,
      activeCounts,
    };
  }

  private async tryFire(alert: ActiveAlert): Promise<"fired" | "cooldown" | "error"> {
    const key = `${ALERT_DEDUP_PREFIX}${alert.alertType}`;
    try {
      const set = await this.deps.redis.client.set(
        key,
        alert.at,
        "EX",
        this.thresholds.cooldownSeconds,
        "NX",
      );
      if (set !== "OK") return "cooldown";
      await this.deps.redis.client.set(
        `${ALERT_ACTIVE_PREFIX}${alert.alertType}`,
        JSON.stringify({ code: alert.code, at: alert.at, value: alert.value }),
        "EX",
        Math.max(this.thresholds.cooldownSeconds * 2, 600),
      );
      this.deps.logger.warn(
        {
          event: "alert_fired",
          alertType: alert.alertType,
          code: alert.code,
          severity: alert.severity,
          value: alert.value,
          threshold: alert.threshold,
        },
        "Operational alert fired",
      );
      await this.deps.operations.appendOperatorEvent({
        eventType: "alert_fired",
        operatorLabel: "system",
        objectType: "alert",
        afterState: {
          alertType: alert.alertType,
          code: alert.code,
          severity: alert.severity,
          value: alert.value,
          threshold: alert.threshold,
        },
        result: "ok",
      });
      return "fired";
    } catch {
      // Redis unavailable: log once without flood control (best effort)
      this.deps.logger.warn(
        { event: "alert_fire_redis_unavailable", alertType: alert.alertType, code: alert.code },
        "Alert fire without Redis dedup",
      );
      return "error";
    }
  }

  private async collectCandidates(out: ActiveAlert[]): Promise<void> {
    const now = new Date().toISOString();
    const t = this.thresholds;
    const client = this.deps.redis.client;
    const db = this.deps.db.db;

    let pending = 0;
    try {
      pending = (await client.llen(AUDIT_JOB_PENDING_KEY)) ?? 0;
      const processing = (await client.llen(AUDIT_JOB_PROCESSING_KEY)) ?? 0;
      const dead = (await client.llen(AUDIT_JOB_DEAD_KEY)) ?? 0;
      void processing;
      void dead;
    } catch {
      // ignore redis queue depth
    }

    if (pending >= t.queueDepthPending) {
      out.push({
        alertType: "QUEUE_DEPTH",
        code: "QUEUE_DEPTH_HIGH",
        severity: pending >= t.queueDepthPending * 2 ? "critical" : "warning",
        value: pending,
        threshold: t.queueDepthPending,
        at: now,
      });
    }

    // Oldest job age: peek first pending payload enqueuedAt if present
    try {
      const raw = await client.lindex(AUDIT_JOB_PENDING_KEY, -1);
      if (raw) {
        const parsed = JSON.parse(raw) as { enqueuedAt?: string };
        if (parsed.enqueuedAt) {
          const ageSec = (Date.now() - Date.parse(parsed.enqueuedAt)) / 1000;
          if (Number.isFinite(ageSec) && ageSec >= t.oldestQueuedJobAgeSeconds) {
            out.push({
              alertType: "OLDEST_JOB_AGE",
              code: "OLDEST_JOB_AGE_HIGH",
              severity: "warning",
              value: Math.round(ageSec),
              threshold: t.oldestQueuedJobAgeSeconds,
              at: now,
            });
          }
        }
      }
    } catch {
      // ignore
    }

    // Audit failure rate (24h)
    try {
      const rows = await db
        .select({
          total: sql<number>`count(*)::int`,
          failed: sql<number>`count(*) filter (where ${audits.status} in ('failed','rejected','timed_out'))::int`,
        })
        .from(audits)
        .where(sql`${audits.createdAt} > now() - interval '24 hours'`);
      const total = Number(rows[0]?.total) || 0;
      const failed = Number(rows[0]?.failed) || 0;
      if (total >= t.auditFailureMinSample) {
        const rate = (failed / total) * 100;
        if (rate >= t.auditFailureRatePercent) {
          out.push({
            alertType: "AUDIT_FAILURE_RATE",
            code: "AUDIT_FAILURE_RATE_HIGH",
            severity: "warning",
            value: Math.round(rate),
            threshold: t.auditFailureRatePercent,
            at: now,
          });
        }
      }
    } catch {
      // ignore
    }

    // SSRF / safety blocks via error codes (24h)
    try {
      const ssrf = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(audits)
        .where(
          sql`${audits.createdAt} > now() - interval '1 hour'
            AND ${audits.errorCode} IN (
              'TARGET_PRIVATE','TARGET_SSRF','SSRF_BLOCKED','TARGET_NOT_ALLOWED',
              'TARGET_DNS_BLOCKED','TARGET_IP_NOT_ALLOWED','TARGET_NOT_AVAILABLE'
            )`,
        );
      const n = Number(ssrf[0]?.count) || 0;
      if (n >= t.ssrfBlockSurgeCount) {
        out.push({
          alertType: "SSRF_BLOCK_SURGE",
          code: "SSRF_BLOCK_SURGE",
          severity: "warning",
          value: n,
          threshold: t.ssrfBlockSurgeCount,
          at: now,
        });
      }
    } catch {
      // ignore
    }

    // Settlement pending age
    try {
      const pendingPay = await db
        .select({
          count: sql<number>`count(*)::int`,
          maxAge: sql<
            string | null
          >`max(extract(epoch from (now() - ${paymentIntents.updatedAt})))::text`,
        })
        .from(paymentIntents)
        .where(sql`${paymentIntents.status} = 'settlement_pending'`);
      const maxAge = Number(pendingPay[0]?.maxAge);
      if (Number.isFinite(maxAge) && maxAge >= t.settlementPendingAgeSeconds) {
        out.push({
          alertType: "SETTLEMENT_PENDING_AGE",
          code: "SETTLEMENT_PENDING_STALE",
          severity: "critical",
          value: Math.round(maxAge),
          threshold: t.settlementPendingAgeSeconds,
          at: now,
        });
      }
    } catch {
      // ignore
    }

    try {
      const mr = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(paymentIntents)
        .where(eqStatus("manual_review"));
      const n = Number(mr[0]?.count) || 0;
      if (n >= t.manualReviewCount) {
        out.push({
          alertType: "MANUAL_REVIEW_COUNT",
          code: "MANUAL_REVIEW_BACKLOG",
          severity: "warning",
          value: n,
          threshold: t.manualReviewCount,
          at: now,
        });
      }
    } catch {
      // ignore
    }

    try {
      const sw = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(paymentIntents)
        .where(
          sql`${paymentIntents.status} = 'settled' AND ${paymentIntents.publicHandle} IS NULL`,
        );
      const n = Number(sw[0]?.count) || 0;
      if (n >= t.settledWithoutAuditCount) {
        out.push({
          alertType: "SETTLED_WITHOUT_AUDIT",
          code: "SETTLED_WITHOUT_AUDIT",
          severity: "critical",
          value: n,
          threshold: t.settledWithoutAuditCount,
          at: now,
        });
      }
    } catch {
      // ignore
    }

    try {
      const ai = await db
        .select({
          total: sql<number>`count(*)::int`,
          failed: sql<number>`count(*) filter (where ${aiEnrichments.status} = 'failed')::int`,
        })
        .from(aiEnrichments)
        .where(sql`${aiEnrichments.createdAt} > now() - interval '24 hours'`);
      const total = Number(ai[0]?.total) || 0;
      const failed = Number(ai[0]?.failed) || 0;
      if (total >= t.aiFailureMinSample) {
        const rate = (failed / total) * 100;
        if (rate >= t.aiFailureRatePercent) {
          out.push({
            alertType: "AI_FAILURE_RATE",
            code: "AI_FAILURE_RATE_HIGH",
            severity: "warning",
            value: Math.round(rate),
            threshold: t.aiFailureRatePercent,
            at: now,
          });
        }
      }
    } catch {
      // ignore
    }

    try {
      const heartbeats = await WorkerHeartbeat.list(this.deps.redis);
      const expected: WorkerType[] = ["audit_queue"];
      for (const wt of expected) {
        const matching = heartbeats.filter((h) => h.payload.workerType === wt);
        if (matching.length === 0) {
          // no heartbeat yet — only alert if we expect workers (informational skip)
          continue;
        }
        if (matching.every((h) => h.stale || h.ageMs / 1000 >= t.workerHeartbeatStaleSeconds)) {
          out.push({
            alertType: "WORKER_HEARTBEAT_STALE",
            code: "WORKER_HEARTBEAT_STALE",
            severity: "critical",
            value: Math.round(Math.max(...matching.map((h) => h.ageMs)) / 1000),
            threshold: t.workerHeartbeatStaleSeconds,
            at: now,
          });
        }
      }
    } catch {
      // ignore
    }

    if (t.retentionFailure && this.deps.lastRetentionFailed?.()) {
      out.push({
        alertType: "RETENTION_FAILURE",
        code: "RETENTION_FAILURE",
        severity: "warning",
        value: 1,
        threshold: 1,
        at: now,
      });
    }
  }
}

function eqStatus(status: string) {
  return sql`${paymentIntents.status} = ${status}`;
}
