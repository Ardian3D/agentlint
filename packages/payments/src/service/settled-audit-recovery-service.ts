/**
 * Server-side recovery for settled payment intents without full audit linkage.
 * Does not re-verify or re-settle. Uses stable idempotency from payment intent.
 *
 * Covers:
 * - settled + null public_handle → create/find audit via stable key, attach both
 * - settled + public_handle + null audit_id → resolve audit by handle, attach UUID
 */

import { randomBytes } from "node:crypto";
import {
  AuditRepository,
  PaymentIntentRepository,
  type DatabaseClient,
  type PaymentIntentRecord,
} from "@agentlint/database";
import { parseRequestSnapshot } from "./payment-application-service.js";

export const RECOVERY_LEASE_MS = 90_000;
export const RECOVERY_GRACE_MS = 15_000;
export const RECOVERY_BATCH_DEFAULT = 10;

export type CreateAuditFromPayment = (input: {
  body: {
    targetUrl: string;
    serviceName?: string;
    serviceDescription?: string;
  };
  /** Stable key derived from payment intent (not client-supplied on recovery). */
  idempotencyKey: string;
  requestId: string;
}) => Promise<{
  publicHandle: string;
  auditId?: string;
  statusCode: number;
}>;

export type SettledAuditRecoveryDeps = {
  db: DatabaseClient;
  hashSecret: string;
  createAudit: CreateAuditFromPayment;
  log?: (msg: string, fields?: Record<string, unknown>) => void;
  leaseMs?: number;
  graceMs?: number;
  batchSize?: number;
};

export type RecoverySweepResult = {
  examined: number;
  recovered: number;
  skipped: number;
  errors: number;
};

/**
 * Stable audit idempotency key bound to a settled payment intent.
 * Used by both the live ASP path and server-side recovery so crash recovery
 * always maps to the same audit row (never a second paid operation).
 */
export function paidAuditIdempotencyKey(
  intent: Pick<PaymentIntentRecord, "requirementId">,
): string {
  return `x402-audit:${intent.requirementId}`;
}

/** @deprecated use paidAuditIdempotencyKey */
export function recoveryIdempotencyKey(intent: PaymentIntentRecord): string {
  return paidAuditIdempotencyKey(intent);
}

export class SettledAuditRecoveryService {
  private readonly intents: PaymentIntentRepository;
  private readonly audits: AuditRepository;
  private readonly leaseMs: number;
  private readonly graceMs: number;
  private readonly batchSize: number;

  constructor(private readonly deps: SettledAuditRecoveryDeps) {
    this.intents = new PaymentIntentRepository(deps.db.db);
    this.audits = new AuditRepository(deps.db.db, deps.hashSecret);
    this.leaseMs = deps.leaseMs ?? RECOVERY_LEASE_MS;
    this.graceMs = deps.graceMs ?? RECOVERY_GRACE_MS;
    this.batchSize = deps.batchSize ?? RECOVERY_BATCH_DEFAULT;
  }

  async sweepOnce(): Promise<RecoverySweepResult> {
    const result: RecoverySweepResult = {
      examined: 0,
      recovered: 0,
      skipped: 0,
      errors: 0,
    };

    const candidates = await this.intents.listSettledWithoutAudit({
      limit: this.batchSize,
      graceMs: this.graceMs,
    });
    result.examined = candidates.length;

    for (const row of candidates) {
      try {
        const ok = await this.recoverOne(row);
        if (ok) result.recovered += 1;
        else result.skipped += 1;
      } catch {
        result.errors += 1;
      }
    }

    this.deps.log?.("payment_settled_audit_recovery_sweep", {
      examined: result.examined,
      recovered: result.recovered,
      skipped: result.skipped,
      errors: result.errors,
    });

    return result;
  }

  /**
   * Recover one settled intent missing full audit linkage.
   * Never re-verifies or re-settles. Never creates a second audit when one
   * already exists for the stable paid idempotency binding.
   */
  async recoverOne(row: PaymentIntentRecord): Promise<boolean> {
    if (row.status !== "settled") return false;
    // Fully linked — nothing to do (also clear stale error if present).
    if (row.publicHandle && row.auditId) {
      if (row.safeErrorCode === "PAYMENT_SETTLEMENT_PENDING") {
        await this.intents.casUpdateStatus({
          id: row.id,
          fromStatus: "settled",
          toStatus: "settled",
          safeErrorCode: null,
        });
        return true;
      }
      return false;
    }

    const token = `rcv_${randomBytes(12).toString("base64url")}`;
    const claimed = await this.intents.claimOwnership({
      id: row.id,
      phase: "recovery",
      token,
      leaseMs: this.leaseMs,
      allowedStatuses: ["settled"],
    });
    if (!claimed) return false;

    // Re-check after claim — another worker may have finished.
    if (claimed.publicHandle && claimed.auditId) {
      if (claimed.safeErrorCode === "PAYMENT_SETTLEMENT_PENDING") {
        await this.intents.casUpdateStatus({
          id: claimed.id,
          fromStatus: "settled",
          toStatus: "settled",
          safeErrorCode: null,
          expectedOwnerToken: token,
          clearOwner: true,
        });
        return true;
      }
      await this.intents.releaseOwnership({ id: claimed.id, token });
      return false;
    }

    // Path A: public_handle present, audit_id null — resolve audit by handle only.
    if (claimed.publicHandle && !claimed.auditId) {
      return this.repairMissingAuditId(claimed, token);
    }

    // Path B: no public_handle — create/find audit via stable idempotency key.
    const snapshot = parseRequestSnapshot(claimed.requestSnapshot);
    if (!snapshot?.targetUrl) {
      await this.intents.releaseOwnership({ id: claimed.id, token });
      this.deps.log?.("payment_recovery_missing_snapshot", {
        requirementIdPrefix: claimed.requirementId.slice(0, 12),
      });
      return false;
    }

    const idempotencyKey = paidAuditIdempotencyKey(claimed);
    const requestId = `payment-recovery-${claimed.requirementId.slice(0, 16)}`;

    let created;
    try {
      created = await this.deps.createAudit({
        body: {
          targetUrl: snapshot.targetUrl,
          serviceName: snapshot.serviceName,
          serviceDescription: snapshot.serviceDescription,
        },
        idempotencyKey,
        requestId,
      });
    } catch {
      await this.intents.releaseOwnership({ id: claimed.id, token });
      throw new Error("recovery_create_audit_failed");
    }

    // Prefer auditId from create path; fall back to handle lookup if omitted.
    let auditId = created.auditId ?? null;
    if (!auditId && created.publicHandle) {
      const byHandle = await this.audits.findByPublicHandle(created.publicHandle);
      auditId = byHandle?.id ?? null;
    }

    const attached = await this.intents.casUpdateStatus({
      id: claimed.id,
      fromStatus: "settled",
      toStatus: "settled",
      publicHandle: created.publicHandle,
      auditId: auditId ?? claimed.auditId,
      safeErrorCode: null,
      expectedOwnerToken: token,
      clearOwner: true,
    });

    if (!attached) {
      const reloaded = await this.intents.findById(claimed.id);
      await this.intents.releaseOwnership({ id: claimed.id, token }).catch(() => null);
      return Boolean(reloaded?.publicHandle);
    }

    return true;
  }

  /**
   * Settled + public_handle + null audit_id: resolve audit UUID by handle and attach.
   * Does not create a new audit. Does not re-settle.
   */
  private async repairMissingAuditId(
    claimed: PaymentIntentRecord,
    token: string,
  ): Promise<boolean> {
    const handle = claimed.publicHandle;
    if (!handle) {
      await this.intents.releaseOwnership({ id: claimed.id, token });
      return false;
    }

    const audit = await this.audits.findByPublicHandle(handle);
    if (!audit) {
      await this.intents.releaseOwnership({ id: claimed.id, token });
      this.deps.log?.("payment_recovery_handle_audit_missing", {
        requirementIdPrefix: claimed.requirementId.slice(0, 12),
        handlePrefix: handle.slice(0, 8),
      });
      return false;
    }

    // Do not replace a different audit if a concurrent worker attached one.
    if (claimed.auditId && claimed.auditId !== audit.id) {
      await this.intents.releaseOwnership({ id: claimed.id, token });
      return false;
    }

    const attached = await this.intents.casUpdateStatus({
      id: claimed.id,
      fromStatus: "settled",
      toStatus: "settled",
      auditId: audit.id,
      publicHandle: handle,
      safeErrorCode: null,
      expectedOwnerToken: token,
      clearOwner: true,
    });

    if (!attached) {
      const reloaded = await this.intents.findById(claimed.id);
      await this.intents.releaseOwnership({ id: claimed.id, token }).catch(() => null);
      // Same audit attached by peer is success; different audit is not our problem.
      return Boolean(reloaded?.auditId === audit.id || reloaded?.publicHandle === handle);
    }

    return true;
  }
}
