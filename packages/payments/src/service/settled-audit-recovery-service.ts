/**
 * Server-side recovery for settled payment intents without audit/public handle.
 * Does not re-verify or re-settle. Uses stable idempotency from payment intent.
 */

import { randomBytes } from "node:crypto";
import {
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
  private readonly leaseMs: number;
  private readonly graceMs: number;
  private readonly batchSize: number;

  constructor(private readonly deps: SettledAuditRecoveryDeps) {
    this.intents = new PaymentIntentRepository(deps.db.db);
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

  async recoverOne(row: PaymentIntentRecord): Promise<boolean> {
    if (row.status !== "settled") return false;
    if (row.publicHandle) return false;

    const token = `rcv_${randomBytes(12).toString("base64url")}`;
    const claimed = await this.intents.claimOwnership({
      id: row.id,
      phase: "recovery",
      token,
      leaseMs: this.leaseMs,
      allowedStatuses: ["settled"],
    });
    if (!claimed) return false;

    // Re-check after claim
    if (claimed.publicHandle) {
      await this.intents.releaseOwnership({ id: claimed.id, token });
      return false;
    }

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

    const attached = await this.intents.casUpdateStatus({
      id: claimed.id,
      fromStatus: "settled",
      toStatus: "settled",
      publicHandle: created.publicHandle,
      auditId: created.auditId ?? claimed.auditId,
      expectedOwnerToken: token,
      clearOwner: true,
    });

    if (!attached) {
      // Another worker attached, or claim lost — reload
      const reloaded = await this.intents.findById(claimed.id);
      await this.intents.releaseOwnership({ id: claimed.id, token }).catch(() => null);
      return Boolean(reloaded?.publicHandle);
    }

    return true;
  }
}
