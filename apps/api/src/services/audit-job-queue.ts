/**
 * Lightweight Redis list queue for public audit execution.
 * No heavy framework — job payload carries only safe identifiers + request URL
 * needed for outbound sampling (never logged).
 */

import type { RedisClient } from "../redis.js";
import type { Logger } from "../logger.js";
import { AuditOrchestrator } from "@agentlint/audit-engine";
import { AiEnrichmentService } from "@agentlint/ai-enrichment";
import type { DatabaseClient } from "@agentlint/database";
import { publicHandleLogPrefix } from "@agentlint/shared";

export const AUDIT_JOB_QUEUE_KEY = "agentlint:audit:jobs";
export const AUDIT_JOB_PROCESSING_KEY = "agentlint:audit:processing";
export const AUDIT_JOB_DEDUP_PREFIX = "agentlint:audit:job:dedup:";

export type AuditJobPayload = {
  schemaVersion: "audit-job-v1";
  auditId: string;
  publicHandle: string;
  /** Full request URL for sampling only — never log this field. */
  requestUrl: string;
  displayUrl: string;
  hostname: string;
  source: "web" | "okx_a2mcp" | "internal";
  requestId?: string;
  serviceName?: string;
  serviceDescription?: string;
  expectedStatusCode?: number;
  expectedContentType?: string;
  enqueuedAt: string;
  attempt: number;
};

export type AuditJobQueueDeps = {
  redis: RedisClient;
  db: DatabaseClient;
  hashSecret: string;
  logger: Logger;
  /** Max job attempts before marking failed. */
  maxAttempts?: number;
  /** When true, fire optional AI enrichment after completed deterministic audit. */
  aiEnabled?: boolean;
};

const MAX_ATTEMPTS_DEFAULT = 2;

export class AuditJobQueue {
  private readonly maxAttempts: number;
  private readonly aiEnabled: boolean;
  private running = false;
  private stopped = false;
  private loopPromise: Promise<void> | null = null;

  constructor(private readonly deps: AuditJobQueueDeps) {
    this.maxAttempts = deps.maxAttempts ?? MAX_ATTEMPTS_DEFAULT;
    this.aiEnabled = deps.aiEnabled ?? false;
  }

  /**
   * Enqueue a job. Deduplicates by auditId so concurrent POSTs do not double-run.
   */
  async enqueue(job: AuditJobPayload): Promise<{ enqueued: boolean }> {
    const dedupKey = `${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`;
    const client = this.deps.redis.client;
    const set = await client.set(dedupKey, "1", "EX", 600, "NX");
    if (set !== "OK") {
      this.deps.logger.info(
        { handlePrefix: publicHandleLogPrefix(job.publicHandle) },
        "Audit job already enqueued",
      );
      return { enqueued: false };
    }
    await client.lpush(AUDIT_JOB_QUEUE_KEY, JSON.stringify(job));
    this.deps.logger.info(
      { handlePrefix: publicHandleLogPrefix(job.publicHandle), attempt: job.attempt },
      "Audit job enqueued",
    );
    return { enqueued: true };
  }

  /** Start background worker loop (bounded BRPOP). */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.stopped = false;
    this.loopPromise = this.loop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.loopPromise) {
      await Promise.race([this.loopPromise, new Promise((resolve) => setTimeout(resolve, 5_000))]);
    }
    this.running = false;
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      try {
        const client = this.deps.redis.client;
        const result = await client.brpop(AUDIT_JOB_QUEUE_KEY, 2);
        if (!result) continue;
        const raw = result[1];
        let job: AuditJobPayload;
        try {
          job = JSON.parse(raw) as AuditJobPayload;
        } catch {
          this.deps.logger.warn("Invalid audit job payload discarded");
          continue;
        }
        await this.processJob(job);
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

  private async processJob(job: AuditJobPayload): Promise<void> {
    const handlePrefix = publicHandleLogPrefix(job.publicHandle);
    this.deps.logger.info({ handlePrefix, attempt: job.attempt }, "Processing audit job");

    try {
      const orchestrator = AuditOrchestrator.create({
        db: this.deps.db,
        hashSecret: this.deps.hashSecret,
      });

      const result = await orchestrator.executePrepared({
        auditId: job.auditId,
        requestUrl: job.requestUrl,
        displayUrl: job.displayUrl,
        hostname: job.hostname,
        source: job.source,
        requestId: job.requestId,
        serviceName: job.serviceName,
        serviceDescription: job.serviceDescription,
        expectedStatusCode: job.expectedStatusCode,
        expectedContentType: job.expectedContentType,
      });

      this.deps.logger.info({ handlePrefix, status: result.status }, "Audit job finished");

      // Optional AI enrichment — never blocks deterministic completion
      if (result.status === "completed" && this.aiEnabled) {
        void this.maybeEnrich(job.auditId, handlePrefix);
      }

      // Clear dedup so re-audits with new auditId are fine; keep short TTL for this id
      await this.deps.redis.client.del(`${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`);
    } catch (error) {
      this.deps.logger.warn(
        {
          handlePrefix,
          err: error instanceof Error ? error.name : "job_error",
          attempt: job.attempt,
        },
        "Audit job failed",
      );

      if (job.attempt + 1 < this.maxAttempts) {
        const retry: AuditJobPayload = {
          ...job,
          attempt: job.attempt + 1,
          enqueuedAt: new Date().toISOString(),
        };
        await this.deps.redis.client.del(`${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`);
        await this.enqueue(retry);
      } else {
        await this.deps.redis.client.del(`${AUDIT_JOB_DEDUP_PREFIX}${job.auditId}`);
      }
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
      // AI failure must never affect audit/report status
      this.deps.logger.info({ handlePrefix }, "Optional AI enrichment skipped or failed");
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
