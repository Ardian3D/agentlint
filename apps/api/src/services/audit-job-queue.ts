/**
 * Durable Redis audit job queue (Phase 6 closure).
 *
 * Pattern B: atomic pending → processing list with visibility lease.
 * Job payload is safe identifiers only ({ auditId, attempt, ... }) — never URLs.
 *
 * Worker:
 * 1. Atomic claim (BLMOVE/RPOPLPUSH) into processing
 * 2. Bind claim token + lease
 * 3. Load audit/target from DB; execute production orchestrator path
 * 4. ACK only after terminal audit state is persisted
 * 5. Expired leases reclaimed; bounded retries; dead-letter after max attempts
 *
 * Does not hold a DB transaction across target HTTP sampling.
 * Lease is not renewed without bound (fixed lease duration per claim).
 */

import { randomBytes } from "node:crypto";
import type { Redis } from "ioredis";
import type { RedisClient } from "../redis.js";
import type { Logger } from "../logger.js";
import { AuditOrchestrator } from "@agentlint/audit-engine";
import { AiEnrichmentService } from "@agentlint/ai-enrichment";
import { AuditRepository, AuditTargetRepository, type DatabaseClient } from "@agentlint/database";
import { publicHandleLogPrefix } from "@agentlint/shared";
import {
  assertSafeSerializedJob,
  parseAuditJobPayload,
  serializeAuditJobPayload,
  type AuditJobPayload,
  type ClaimedAuditJob,
} from "./audit-job-payload.js";

export const AUDIT_JOB_PENDING_KEY = "agentlint:audit:jobs:pending";
export const AUDIT_JOB_PROCESSING_KEY = "agentlint:audit:jobs:processing";
export const AUDIT_JOB_DEAD_KEY = "agentlint:audit:jobs:dead";
export const AUDIT_JOB_OUTBOX_KEY = "agentlint:audit:jobs:outbox";
export const AUDIT_JOB_LEASE_PREFIX = "agentlint:audit:job:lease:";
export const AUDIT_JOB_DEDUP_PREFIX = "agentlint:audit:job:dedup:";
/** Atomic recovery claim so two sweep workers cannot enqueue the same orphan twice. */
export const AUDIT_JOB_RECOVERY_PREFIX = "agentlint:audit:job:recovery:";

/** @deprecated Use AUDIT_JOB_PENDING_KEY — kept for migration of leftover keys. */
export const AUDIT_JOB_QUEUE_KEY = AUDIT_JOB_PENDING_KEY;

export type { AuditJobPayload };

export type AuditJobQueueDeps = {
  redis: RedisClient;
  db: DatabaseClient;
  hashSecret: string;
  logger: Logger;
  /** Max job attempts before dead-letter / terminal fail. Default 3. */
  maxAttempts?: number;
  /** Lease duration in ms. Default 120_000. Not renewed unboundedly. */
  leaseMs?: number;
  /** Stale DB `running` older than this may be reclaimed. Default = leaseMs. */
  staleRunningMs?: number;
  /** When true, fire optional AI enrichment after completed deterministic audit. */
  aiEnabled?: boolean;
  /** How often to reclaim expired processing jobs, drain outbox, and sweep orphans (ms). */
  recoveryIntervalMs?: number;
  /**
   * Only recover DB pending audits older than this grace window (ms).
   * Prevents racing freshly prepared audits still being enqueued by the create path.
   * Default 60_000.
   */
  orphanGraceMs?: number;
  /** Max orphan pending audits to consider per sweep. Default 20, hard cap 100. */
  orphanRecoveryBatchSize?: number;
  /**
   * Phase 8: when returns false, worker requeues claimed jobs without target HTTP
   * and without marking audits failed (operator execution pause).
   */
  isExecutionEnabled?: () => Promise<boolean>;
  /** Phase 8 denylist re-check before outbound target call. */
  checkTargetDenylist?: (input: {
    hostname: string;
    origin?: string | null;
  }) => Promise<{ blocked: boolean; reasonCode?: string }>;
  /** Phase 8 runtime AI kill switch (AND with aiEnabled env). */
  isAiEnrichmentEnabled?: () => Promise<boolean>;
  /** Optional concurrency lease acquire/release for global + per-host caps. */
  acquireExecutionPermits?: (
    hostname: string,
  ) => Promise<
    | { ok: true; release: () => Promise<void> }
    | { ok: false; retryAfterSeconds: number; unavailable?: boolean }
  >;
  /** Optional heartbeat callback (audit worker). */
  onHeartbeat?: () => Promise<void>;
};

const MAX_ATTEMPTS_DEFAULT = 3;
const LEASE_MS_DEFAULT = 120_000;
const RECOVERY_INTERVAL_DEFAULT = 5_000;
const ORPHAN_GRACE_MS_DEFAULT = 60_000;
const ORPHAN_BATCH_DEFAULT = 20;
const DEDUP_TTL_SECONDS = 600;
const RECOVERY_CLAIM_TTL_SECONDS = 600;

export class AuditJobQueue {
  private readonly maxAttempts: number;
  private readonly leaseMs: number;
  private readonly staleRunningMs: number;
  private readonly aiEnabled: boolean;
  private readonly recoveryIntervalMs: number;
  private readonly orphanGraceMs: number;
  private readonly orphanRecoveryBatchSize: number;
  private running = false;
  private stopped = false;
  private loopPromise: Promise<void> | null = null;
  private recoveryPromise: Promise<void> | null = null;

  constructor(private readonly deps: AuditJobQueueDeps) {
    this.maxAttempts = deps.maxAttempts ?? MAX_ATTEMPTS_DEFAULT;
    this.leaseMs = deps.leaseMs ?? LEASE_MS_DEFAULT;
    this.staleRunningMs = deps.staleRunningMs ?? this.leaseMs;
    this.aiEnabled = deps.aiEnabled ?? false;
    this.recoveryIntervalMs = deps.recoveryIntervalMs ?? RECOVERY_INTERVAL_DEFAULT;
    this.orphanGraceMs = deps.orphanGraceMs ?? ORPHAN_GRACE_MS_DEFAULT;
    this.orphanRecoveryBatchSize = Math.max(
      1,
      Math.min(deps.orphanRecoveryBatchSize ?? ORPHAN_BATCH_DEFAULT, 100),
    );
  }

  /**
   * Durably enqueue a job. Payload must be safe identifiers only.
   * Deduplicates by auditId so concurrent POSTs do not double-run.
   * Throws on Redis failure so callers can fail closed / outbox.
   */
  async enqueue(job: AuditJobPayload): Promise<{ enqueued: boolean }> {
    const payload = parseAuditJobPayload(job);
    const serialized = serializeAuditJobPayload(payload);
    assertSafeSerializedJob(serialized);

    const client = this.deps.redis.client;
    const dedupKey = `${AUDIT_JOB_DEDUP_PREFIX}${payload.auditId}`;
    const set = await client.set(dedupKey, "1", "EX", DEDUP_TTL_SECONDS, "NX");
    if (set !== "OK") {
      this.deps.logger.info(
        { auditIdPrefix: payload.auditId.slice(0, 8) },
        "Audit job already enqueued",
      );
      return { enqueued: false };
    }

    try {
      await client.lpush(AUDIT_JOB_PENDING_KEY, serialized);
    } catch (error) {
      await client.del(dedupKey).catch(() => undefined);
      throw error;
    }

    this.deps.logger.info(
      { auditIdPrefix: payload.auditId.slice(0, 8), attempt: payload.attempt },
      "Audit job enqueued",
    );
    return { enqueued: true };
  }

  /**
   * Record a prepared audit that still needs a job after enqueue failure.
   * Safe identifiers only. Recovery drains this into the pending queue.
   */
  async writeOutbox(job: AuditJobPayload): Promise<void> {
    const payload = parseAuditJobPayload(job);
    const serialized = serializeAuditJobPayload(payload);
    assertSafeSerializedJob(serialized);
    await this.deps.redis.client.lpush(AUDIT_JOB_OUTBOX_KEY, serialized);
    this.deps.logger.warn(
      { auditIdPrefix: payload.auditId.slice(0, 8) },
      "Audit job written to outbox after enqueue failure",
    );
  }

  /** Start background worker + recovery loops. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.stopped = false;
    this.loopPromise = this.loop();
    this.recoveryPromise = this.recoveryLoop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    const wait = Promise.all([
      this.loopPromise ?? Promise.resolve(),
      this.recoveryPromise ?? Promise.resolve(),
    ]);
    await Promise.race([wait, new Promise((resolve) => setTimeout(resolve, 5_000))]);
    this.running = false;
  }

  /**
   * Atomic claim: move one job pending → processing and bind a lease.
   * Returns null when queue is empty (after timeout).
   * Exposed for tests.
   */
  async claim(timeoutSeconds = 2): Promise<ClaimedAuditJob | null> {
    const client = this.deps.redis.client;
    // Prefer BLMOVE (Redis 6.2+); fall back to BRPOPLPUSH.
    let raw: string | null = null;
    try {
      raw = await (client as Redis).blmove(
        AUDIT_JOB_PENDING_KEY,
        AUDIT_JOB_PROCESSING_KEY,
        "RIGHT",
        "LEFT",
        timeoutSeconds,
      );
    } catch {
      const moved = await client.brpoplpush(
        AUDIT_JOB_PENDING_KEY,
        AUDIT_JOB_PROCESSING_KEY,
        timeoutSeconds,
      );
      raw = moved;
    }

    if (!raw) return null;

    let payload: AuditJobPayload;
    try {
      payload = parseAuditJobPayload(JSON.parse(raw));
    } catch {
      this.deps.logger.warn("Invalid audit job payload discarded from claim");
      await client.lrem(AUDIT_JOB_PROCESSING_KEY, 1, raw).catch(() => undefined);
      return null;
    }

    const claimToken = randomBytes(16).toString("base64url");
    const claimedAt = new Date();
    const leaseExpiresAt = new Date(claimedAt.getTime() + this.leaseMs);
    const leaseKey = `${AUDIT_JOB_LEASE_PREFIX}${payload.auditId}`;
    const leaseSeconds = Math.max(1, Math.ceil(this.leaseMs / 1000));

    await client.set(
      leaseKey,
      JSON.stringify({
        claimToken,
        claimedAt: claimedAt.toISOString(),
        leaseExpiresAt: leaseExpiresAt.toISOString(),
        attempt: payload.attempt,
        job: payload,
      }),
      "EX",
      leaseSeconds,
    );

    return {
      ...payload,
      claimToken,
      claimedAt: claimedAt.toISOString(),
      leaseExpiresAt: leaseExpiresAt.toISOString(),
    };
  }

  /**
   * ACK only after terminal audit state is stored.
   * Removes processing entry + lease + dedup.
   */
  async ack(job: ClaimedAuditJob): Promise<void> {
    const client = this.deps.redis.client;
    const serialized = serializeAuditJobPayload({
      schemaVersion: job.schemaVersion,
      auditId: job.auditId,
      attempt: job.attempt,
      enqueuedAt: job.enqueuedAt,
      requestId: job.requestId,
    });
    await client.lrem(AUDIT_JOB_PROCESSING_KEY, 0, serialized);
    // Also remove any processing variants (attempt may match)
    await this.removeProcessingByAuditId(job.auditId);
    await client.del(`${AUDIT_JOB_LEASE_PREFIX}${job.auditId}`);
    await client.del(`${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`);
  }

  /**
   * Reclaim expired processing jobs back to pending (or dead-letter).
   * Exposed for tests and recovery loop.
   */
  async reclaimExpired(): Promise<number> {
    const client = this.deps.redis.client;
    const items = await client.lrange(AUDIT_JOB_PROCESSING_KEY, 0, -1);
    let reclaimed = 0;
    const now = Date.now();

    for (const raw of items) {
      let payload: AuditJobPayload;
      try {
        payload = parseAuditJobPayload(JSON.parse(raw));
      } catch {
        await client.lrem(AUDIT_JOB_PROCESSING_KEY, 1, raw).catch(() => undefined);
        continue;
      }

      const leaseRaw = await client.get(`${AUDIT_JOB_LEASE_PREFIX}${payload.auditId}`);
      let expired = !leaseRaw;
      if (leaseRaw) {
        try {
          const lease = JSON.parse(leaseRaw) as { leaseExpiresAt?: string };
          if (lease.leaseExpiresAt && new Date(lease.leaseExpiresAt).getTime() <= now) {
            expired = true;
          } else if (lease.leaseExpiresAt && new Date(lease.leaseExpiresAt).getTime() > now) {
            expired = false;
          }
        } catch {
          expired = true;
        }
      }

      if (!expired) continue;

      await client.lrem(AUDIT_JOB_PROCESSING_KEY, 1, raw);
      await client.del(`${AUDIT_JOB_LEASE_PREFIX}${payload.auditId}`);
      await client.del(`${AUDIT_JOB_DEDUP_PREFIX}${payload.auditId}`);

      const nextAttempt = payload.attempt + 1;
      if (nextAttempt >= this.maxAttempts) {
        await this.deadLetter(payload, "lease_expired_max_attempts");
        await this.markAuditTerminalFailed(payload.auditId, "QUEUE_RETRY_EXHAUSTED");
        reclaimed += 1;
        continue;
      }

      const retry: AuditJobPayload = {
        ...payload,
        attempt: nextAttempt,
        enqueuedAt: new Date().toISOString(),
      };
      await this.enqueue(retry);
      reclaimed += 1;
    }

    return reclaimed;
  }

  /** Drain outbox into pending queue (exactly-once via enqueue dedup). */
  async drainOutbox(): Promise<number> {
    const client = this.deps.redis.client;
    let drained = 0;
    for (;;) {
      const raw = await client.rpop(AUDIT_JOB_OUTBOX_KEY);
      if (!raw) break;
      try {
        const payload = parseAuditJobPayload(JSON.parse(raw));
        await this.enqueue(payload);
        drained += 1;
      } catch {
        this.deps.logger.warn("Invalid outbox job discarded");
      }
    }
    return drained;
  }

  /**
   * Bounded DB recovery sweep after full Redis queue/outbox loss.
   *
   * Selects only `pending` audits older than the grace period, with no
   * pending/processing/outbox/lease/dedup/recovery marker. Claims each
   * orphan atomically (Redis SET NX) so two recovery workers enqueue once.
   * Payload remains auditId-only. Never requeues terminal audits.
   * Enqueue failure is retryable and never deletes the audit row.
   * Does not hold a DB transaction across target HTTP (only enqueues).
   */
  async recoverOrphanPendingAudits(
    limit = this.orphanRecoveryBatchSize,
  ): Promise<{ considered: number; enqueued: number; skipped: number }> {
    const batch = Math.max(1, Math.min(Math.floor(limit), 100));
    const audits = new AuditRepository(this.deps.db.db, this.deps.hashSecret);
    const createdBefore = new Date(Date.now() - this.orphanGraceMs);

    let candidates;
    try {
      candidates = await audits.listPendingCreatedBefore(createdBefore, batch);
    } catch (error) {
      this.deps.logger.warn(
        { err: error instanceof Error ? error.name : "db_error" },
        "Orphan pending audit list failed",
      );
      return { considered: 0, enqueued: 0, skipped: 0 };
    }

    let enqueued = 0;
    let skipped = 0;

    for (const candidate of candidates) {
      if (this.stopped) break;

      // Never requeue terminal rows (race: completed between list and claim)
      if (candidate.status !== "pending") {
        skipped += 1;
        continue;
      }

      const auditIdPrefix = candidate.id.slice(0, 8);

      // Skip if any queue/outbox/processing/lease/dedup marker still exists
      if (await this.hasQueueOrOutboxMarker(candidate.id)) {
        skipped += 1;
        continue;
      }

      // Atomic recovery claim — only one sweep worker wins
      const claimed = await this.tryClaimOrphanRecovery(candidate.id);
      if (!claimed) {
        skipped += 1;
        continue;
      }

      // Re-load: another path may have completed or rejected the audit
      const fresh = await audits.findById(candidate.id);
      if (!fresh || fresh.status !== "pending") {
        await this.releaseOrphanRecoveryClaim(candidate.id);
        skipped += 1;
        continue;
      }

      // Double-check markers after claim (job may have been enqueued concurrently)
      if (await this.hasQueueOrOutboxMarker(candidate.id)) {
        await this.releaseOrphanRecoveryClaim(candidate.id);
        skipped += 1;
        continue;
      }

      const job: AuditJobPayload = {
        schemaVersion: "audit-job-v2",
        auditId: candidate.id,
        attempt: 0,
        enqueuedAt: new Date().toISOString(),
      };

      try {
        const result = await this.enqueue(job);
        if (result.enqueued) {
          enqueued += 1;
          this.deps.logger.info(
            { auditIdPrefix },
            "Orphan pending audit re-enqueued after recovery sweep",
          );
        } else {
          // Dedup already held — treat as recovered, keep claim briefly
          skipped += 1;
        }
      } catch {
        // Enqueue failed: release claim so a later sweep can retry.
        // Never delete the audit; never log raw URLs.
        await this.releaseOrphanRecoveryClaim(candidate.id);
        this.deps.logger.warn(
          { auditIdPrefix },
          "Orphan recovery enqueue failed; will retry on next sweep",
        );
        skipped += 1;
      }
    }

    return { considered: candidates.length, enqueued, skipped };
  }

  /**
   * True when Redis still holds any durable marker for this auditId
   * (pending list, processing list, outbox, lease, or enqueue dedup).
   */
  async hasQueueOrOutboxMarker(auditId: string): Promise<boolean> {
    const client = this.deps.redis.client;
    const dedup = await client.get(`${AUDIT_JOB_DEDUP_PREFIX}${auditId}`);
    if (dedup) return true;
    const lease = await client.get(`${AUDIT_JOB_LEASE_PREFIX}${auditId}`);
    if (lease) return true;

    for (const key of [AUDIT_JOB_PENDING_KEY, AUDIT_JOB_PROCESSING_KEY, AUDIT_JOB_OUTBOX_KEY]) {
      const items = await client.lrange(key, 0, -1);
      for (const raw of items) {
        try {
          const parsed = JSON.parse(raw) as { auditId?: string };
          if (parsed.auditId === auditId) return true;
        } catch {
          // ignore malformed
        }
      }
    }
    return false;
  }

  /** Atomic SET NX recovery claim. Exposed for tests. */
  async tryClaimOrphanRecovery(auditId: string): Promise<boolean> {
    const key = `${AUDIT_JOB_RECOVERY_PREFIX}${auditId}`;
    const set = await this.deps.redis.client.set(key, "1", "EX", RECOVERY_CLAIM_TTL_SECONDS, "NX");
    return set === "OK";
  }

  async releaseOrphanRecoveryClaim(auditId: string): Promise<void> {
    await this.deps.redis.client
      .del(`${AUDIT_JOB_RECOVERY_PREFIX}${auditId}`)
      .catch(() => undefined);
  }

  /** Process a single claimed job (production path only). Exposed for tests. */
  async processClaimed(job: ClaimedAuditJob): Promise<{ status: string }> {
    const auditIdPrefix = job.auditId.slice(0, 8);
    this.deps.logger.info({ auditIdPrefix, attempt: job.attempt }, "Processing audit job");

    try {
      // Phase 8: operator execution pause — requeue without failing the audit.
      // Already-running bounded HTTP (if any) is not started until permits + checks pass.
      if (this.deps.isExecutionEnabled) {
        const enabled = await this.deps.isExecutionEnabled();
        if (!enabled) {
          this.deps.logger.info(
            { auditIdPrefix, event: "execution_paused_requeue" },
            "Execution paused; requeueing audit job without failure",
          );
          await this.requeueClaimed(job);
          return { status: "paused" };
        }
      }

      const audits = new AuditRepository(this.deps.db.db, this.deps.hashSecret);
      const targets = new AuditTargetRepository(this.deps.db.db);
      const audit = await audits.findById(job.auditId);

      if (!audit) {
        this.deps.logger.warn({ auditIdPrefix }, "Audit missing; ACKing orphan job");
        await this.ack(job);
        return { status: "missing" };
      }

      // Terminal: never re-sample
      if (
        audit.status === "completed" ||
        audit.status === "failed" ||
        audit.status === "rejected" ||
        audit.status === "timed_out"
      ) {
        await this.ack(job);
        return { status: audit.status };
      }

      const target = await targets.findById(audit.targetId);
      if (!target) {
        await this.markAuditTerminalFailed(job.auditId, "TARGET_NOT_FOUND");
        await this.ack(job);
        return { status: "failed" };
      }

      // Safe URL only: persisted normalized URL has no query/credentials
      const requestUrl = target.normalizedUrl;
      const displayUrl = target.normalizedUrl;
      const hostname = target.hostname;
      const snap = audit.inputSnapshot;

      // Phase 8: re-check denylist at execution (catatches newly blocked targets).
      // Do not re-charge paid users; mark rejected with safe operator code.
      if (this.deps.checkTargetDenylist) {
        const deny = await this.deps.checkTargetDenylist({
          hostname,
          origin: requestUrl,
        });
        if (deny.blocked) {
          this.deps.logger.info(
            {
              auditIdPrefix,
              event: "denylist_block_execution",
              reasonCode: deny.reasonCode,
            },
            "Target denylist blocked execution",
          );
          await this.markAuditTerminalFailed(job.auditId, "TARGET_NOT_AVAILABLE");
          await this.ack(job);
          return { status: "rejected" };
        }
      }

      let releasePermits: (() => Promise<void>) | null = null;
      if (this.deps.acquireExecutionPermits) {
        const permits = await this.deps.acquireExecutionPermits(hostname);
        if (!permits.ok) {
          // Capacity: requeue without counting as permanent failure (preserve attempt).
          this.deps.logger.info(
            { auditIdPrefix, event: "concurrency_deferred" },
            "Concurrency capacity full; requeueing",
          );
          await this.requeueClaimed(job);
          return { status: "deferred" };
        }
        releasePermits = permits.release;
      }

      try {
        const orchestrator = AuditOrchestrator.create({
          db: this.deps.db,
          hashSecret: this.deps.hashSecret,
        });

        const result = await orchestrator.executePrepared({
          auditId: job.auditId,
          requestUrl,
          displayUrl,
          hostname,
          source: audit.source,
          requestId: job.requestId,
          serviceName: snap.serviceName,
          serviceDescription: snap.serviceDescription,
          expectedStatusCode: snap.expectedStatusCode ?? undefined,
          expectedContentType: snap.expectedContentType ?? undefined,
          staleRunningMs: this.staleRunningMs,
        });

        this.deps.logger.info(
          {
            auditIdPrefix,
            handlePrefix: publicHandleLogPrefix(result.publicHandle),
            status: result.status,
          },
          "Audit job finished",
        );

        const terminal =
          result.status === "completed" ||
          result.status === "failed" ||
          result.status === "rejected" ||
          result.status === "timed_out";

        // ACK only after terminal audit state is stored. ACK failure must not re-sample
        // or duplicate completed reports — reclaim will clean processing entries.
        try {
          await this.ack(job);
        } catch {
          this.deps.logger.warn(
            { auditIdPrefix },
            "Audit job ACK failed after execution; audit state already terminal or observed",
          );
        }

        if (terminal && result.status === "completed" && this.aiEnabled) {
          let aiOk = true;
          if (this.deps.isAiEnrichmentEnabled) {
            aiOk = await this.deps.isAiEnrichmentEnabled();
          }
          if (aiOk) {
            void this.maybeEnrich(job.auditId, publicHandleLogPrefix(result.publicHandle));
          }
        }

        return { status: result.status };
      } finally {
        if (releasePermits) {
          await releasePermits().catch(() => undefined);
        }
      }
    } catch (error) {
      this.deps.logger.warn(
        {
          auditIdPrefix,
          err: error instanceof Error ? error.name : "job_error",
          attempt: job.attempt,
        },
        "Audit job failed",
      );

      // If audit is already terminal, ACK and do not retry sampling.
      try {
        const audits = new AuditRepository(this.deps.db.db, this.deps.hashSecret);
        const current = await audits.findById(job.auditId);
        if (
          current &&
          (current.status === "completed" ||
            current.status === "failed" ||
            current.status === "rejected" ||
            current.status === "timed_out")
        ) {
          await this.ack(job).catch(() => undefined);
          return { status: current.status };
        }
      } catch {
        // fall through to failure handling
      }

      await this.handleFailure(job);
      return { status: "error" };
    }
  }

  private async handleFailure(job: ClaimedAuditJob): Promise<void> {
    const client = this.deps.redis.client;
    const serialized = serializeAuditJobPayload({
      schemaVersion: job.schemaVersion,
      auditId: job.auditId,
      attempt: job.attempt,
      enqueuedAt: job.enqueuedAt,
      requestId: job.requestId,
    });
    await client.lrem(AUDIT_JOB_PROCESSING_KEY, 0, serialized);
    await this.removeProcessingByAuditId(job.auditId);
    await client.del(`${AUDIT_JOB_LEASE_PREFIX}${job.auditId}`);
    await client.del(`${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`);

    const nextAttempt = job.attempt + 1;
    if (nextAttempt >= this.maxAttempts) {
      await this.deadLetter(job, "max_attempts");
      await this.markAuditTerminalFailed(job.auditId, "QUEUE_RETRY_EXHAUSTED");
      return;
    }

    const retry: AuditJobPayload = {
      schemaVersion: "audit-job-v2",
      auditId: job.auditId,
      attempt: nextAttempt,
      enqueuedAt: new Date().toISOString(),
      requestId: job.requestId,
    };
    try {
      await this.enqueue(retry);
    } catch {
      try {
        await this.writeOutbox(retry);
      } catch {
        await this.markAuditTerminalFailed(job.auditId, "QUEUE_UNAVAILABLE");
      }
    }
  }

  private async deadLetter(job: AuditJobPayload, reason: string): Promise<void> {
    const serialized = serializeAuditJobPayload({
      schemaVersion: job.schemaVersion,
      auditId: job.auditId,
      attempt: job.attempt,
      enqueuedAt: job.enqueuedAt,
      requestId: job.requestId,
    });
    assertSafeSerializedJob(serialized);
    await this.deps.redis.client.lpush(
      AUDIT_JOB_DEAD_KEY,
      JSON.stringify({
        ...JSON.parse(serialized),
        deadLetteredAt: new Date().toISOString(),
        reason,
      }),
    );
    this.deps.logger.warn(
      { auditIdPrefix: job.auditId.slice(0, 8), reason },
      "Audit job dead-lettered",
    );
  }

  private async markAuditTerminalFailed(auditId: string, errorCode: string): Promise<void> {
    try {
      const audits = new AuditRepository(this.deps.db.db, this.deps.hashSecret);
      const audit = await audits.findById(auditId);
      if (!audit) return;
      if (
        audit.status === "completed" ||
        audit.status === "failed" ||
        audit.status === "rejected" ||
        audit.status === "timed_out"
      ) {
        return;
      }
      if (audit.status === "pending") {
        // pending → rejected is allowed; use failed path via running for "failed"
        try {
          await audits.markRunning(auditId);
        } catch {
          // race
        }
      }
      const current = await audits.findById(auditId);
      if (current && (current.status === "running" || current.status === "pending")) {
        if (current.status === "pending") {
          await audits.markFailed(auditId, { status: "rejected", errorCode });
        } else {
          await audits.markFailed(auditId, { status: "failed", errorCode });
        }
      }
    } catch {
      // best effort — never throw into worker loop
    }
  }

  private async removeProcessingByAuditId(auditId: string): Promise<void> {
    const client = this.deps.redis.client;
    const items = await client.lrange(AUDIT_JOB_PROCESSING_KEY, 0, -1);
    for (const raw of items) {
      try {
        const parsed = JSON.parse(raw) as { auditId?: string };
        if (parsed.auditId === auditId) {
          await client.lrem(AUDIT_JOB_PROCESSING_KEY, 1, raw);
        }
      } catch {
        // skip
      }
    }
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      try {
        if (this.deps.onHeartbeat) {
          await this.deps.onHeartbeat().catch(() => undefined);
        }
        // When execution paused, do not claim (avoids thrashing requeue). Jobs stay pending.
        if (this.deps.isExecutionEnabled) {
          const enabled = await this.deps.isExecutionEnabled();
          if (!enabled) {
            await sleep(2_000);
            continue;
          }
        }
        const claimed = await this.claim(2);
        if (!claimed) continue;
        if (this.stopped) {
          // Graceful: put job back to pending for another worker
          await this.requeueClaimed(claimed);
          break;
        }
        await this.processClaimed(claimed);
      } catch (error) {
        if (this.stopped) break;
        this.deps.logger.warn(
          { err: error instanceof Error ? error.name : "worker_error" },
          "Audit worker loop error",
        );
        await sleep(500);
      }
    }
  }

  private async recoveryLoop(): Promise<void> {
    while (!this.stopped) {
      try {
        await this.drainOutbox();
        // Reclaim expired leases even while paused so leases do not stick forever.
        await this.reclaimExpired();
        // Orphan recovery may re-enqueue; execution pause still blocks processClaimed.
        await this.recoverOrphanPendingAudits();
      } catch (error) {
        this.deps.logger.warn(
          { err: error instanceof Error ? error.name : "recovery_error" },
          "Audit queue recovery error",
        );
      }
      await sleep(this.recoveryIntervalMs);
    }
  }

  private async requeueClaimed(job: ClaimedAuditJob): Promise<void> {
    const client = this.deps.redis.client;
    await this.removeProcessingByAuditId(job.auditId);
    await client.del(`${AUDIT_JOB_LEASE_PREFIX}${job.auditId}`);
    await client.del(`${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`);
    try {
      await this.enqueue({
        schemaVersion: "audit-job-v2",
        auditId: job.auditId,
        attempt: job.attempt,
        enqueuedAt: job.enqueuedAt,
        requestId: job.requestId,
      });
    } catch {
      await this.writeOutbox({
        schemaVersion: "audit-job-v2",
        auditId: job.auditId,
        attempt: job.attempt,
        enqueuedAt: job.enqueuedAt,
        requestId: job.requestId,
      }).catch(() => undefined);
    }
  }

  private async maybeEnrich(auditId: string, handlePrefix: string): Promise<void> {
    try {
      const service = new AiEnrichmentService({
        db: this.deps.db.db,
        hashSecret: this.deps.hashSecret,
      });
      await service.enrich({ auditId });
      this.deps.logger.info({ handlePrefix }, "Optional AI enrichment finished");
    } catch {
      this.deps.logger.info({ handlePrefix }, "Optional AI enrichment skipped or failed");
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
