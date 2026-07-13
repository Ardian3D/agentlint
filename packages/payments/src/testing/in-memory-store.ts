/**
 * Lightweight in-memory payment intent store for offline fixtures.
 * Mirrors PaymentIntentRepository CAS + claim semantics without Postgres.
 */

import type { PaymentIntentRecord } from "@agentlint/database";
import { randomUUID } from "node:crypto";

export type MemoryIntent = PaymentIntentRecord;

export class InMemoryPaymentIntentStore {
  private rows = new Map<string, MemoryIntent>();
  private byRequirement = new Map<string, string>();
  private byAuth = new Map<string, string>();
  private byIdem = new Map<string, string>();

  create(input: {
    requirementId: string;
    requirementHash: string;
    operationType: string;
    resource: string;
    protocolVersion: number;
    scheme: string;
    network: string;
    chainId: number;
    assetAddress: string;
    assetSymbol: string;
    assetDecimals: number;
    amountBaseUnits: string;
    recipient: string;
    status?: string;
    idempotencyKeyHash?: string | null;
    requestFingerprint?: string | null;
    requestSnapshot?: string | null;
    priceVersion: string;
    expiresAt: Date;
  }): MemoryIntent {
    if (input.idempotencyKeyHash && this.byIdem.has(input.idempotencyKeyHash)) {
      throw new Error("IDEMPOTENCY_CONFLICT");
    }
    const now = new Date().toISOString();
    const row: MemoryIntent = {
      id: randomUUID(),
      requirementId: input.requirementId,
      requirementHash: input.requirementHash,
      operationType: input.operationType,
      resource: input.resource,
      protocolVersion: input.protocolVersion,
      scheme: input.scheme,
      network: input.network,
      chainId: input.chainId,
      assetAddress: input.assetAddress,
      assetSymbol: input.assetSymbol,
      assetDecimals: input.assetDecimals,
      amountBaseUnits: input.amountBaseUnits,
      recipient: input.recipient,
      status: input.status ?? "required",
      authorizationFingerprint: null,
      settlementTxHash: null,
      idempotencyKeyHash: input.idempotencyKeyHash ?? null,
      requestFingerprint: input.requestFingerprint ?? null,
      requestSnapshot: input.requestSnapshot ?? null,
      auditId: null,
      publicHandle: null,
      safeErrorCode: null,
      priceVersion: input.priceVersion,
      expiresAt: input.expiresAt.toISOString(),
      verifiedAt: null,
      settledAt: null,
      ownerToken: null,
      ownerPhase: null,
      ownerExpiresAt: null,
      reconcileAttempts: 0,
      lastReconcileAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(row.id, row);
    this.byRequirement.set(row.requirementId, row.id);
    if (row.idempotencyKeyHash) this.byIdem.set(row.idempotencyKeyHash, row.id);
    return { ...row };
  }

  getById(id: string): MemoryIntent | null {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  findByRequirementId(id: string): MemoryIntent | null {
    const pk = this.byRequirement.get(id);
    return pk ? { ...this.rows.get(pk)! } : null;
  }

  findByIdempotencyKeyHash(hash: string): MemoryIntent | null {
    const pk = this.byIdem.get(hash);
    return pk ? { ...this.rows.get(pk)! } : null;
  }

  findByAuthorizationFingerprint(fp: string): MemoryIntent | null {
    const pk = this.byAuth.get(fp);
    return pk ? { ...this.rows.get(pk)! } : null;
  }

  claimOwnership(params: {
    id: string;
    phase: string;
    token: string;
    leaseMs: number;
    allowedStatuses: string[];
  }): MemoryIntent | null {
    const row = this.rows.get(params.id);
    if (!row) return null;
    if (!params.allowedStatuses.includes(row.status)) return null;
    const now = Date.now();
    if (row.ownerToken && row.ownerExpiresAt && new Date(row.ownerExpiresAt).getTime() > now) {
      return null;
    }
    row.ownerToken = params.token;
    row.ownerPhase = params.phase;
    row.ownerExpiresAt = new Date(now + params.leaseMs).toISOString();
    row.updatedAt = new Date().toISOString();
    return { ...row };
  }

  casUpdateStatus(params: {
    id: string;
    fromStatus: string;
    toStatus: string;
    authorizationFingerprint?: string | null;
    settlementTxHash?: string | null;
    safeErrorCode?: string | null;
    auditId?: string | null;
    publicHandle?: string | null;
    expectedOwnerToken?: string | null;
    ownerToken?: string | null;
    ownerPhase?: string | null;
    clearOwner?: boolean;
    incrementReconcileAttempts?: boolean;
  }): MemoryIntent | null {
    const row = this.rows.get(params.id);
    if (!row) return null;
    if (row.status !== params.fromStatus) {
      if (!(params.fromStatus === params.toStatus && params.fromStatus === "settlement_pending")) {
        return null;
      }
    }
    if (
      params.expectedOwnerToken !== undefined &&
      params.expectedOwnerToken !== null &&
      row.ownerToken !== params.expectedOwnerToken
    ) {
      return null;
    }
    const now = new Date().toISOString();
    if (params.authorizationFingerprint) {
      if (
        this.byAuth.has(params.authorizationFingerprint) &&
        this.byAuth.get(params.authorizationFingerprint) !== row.id
      ) {
        return null;
      }
      row.authorizationFingerprint = params.authorizationFingerprint;
      this.byAuth.set(params.authorizationFingerprint, row.id);
    }
    if (params.settlementTxHash !== undefined) row.settlementTxHash = params.settlementTxHash;
    if (params.safeErrorCode !== undefined) row.safeErrorCode = params.safeErrorCode;
    if (params.auditId !== undefined) row.auditId = params.auditId;
    if (params.publicHandle !== undefined) row.publicHandle = params.publicHandle;
    if (params.clearOwner) {
      row.ownerToken = null;
      row.ownerPhase = null;
      row.ownerExpiresAt = null;
    } else {
      if (params.ownerToken !== undefined) row.ownerToken = params.ownerToken;
      if (params.ownerPhase !== undefined) row.ownerPhase = params.ownerPhase;
    }
    if (params.incrementReconcileAttempts) {
      row.reconcileAttempts += 1;
      row.lastReconcileAt = now;
    }
    if (
      params.toStatus === "verified" ||
      params.toStatus === "settlement_pending" ||
      params.toStatus === "settled"
    ) {
      row.verifiedAt = row.verifiedAt ?? now;
    }
    if (params.toStatus === "settled") row.settledAt = now;
    row.status = params.toStatus;
    row.updatedAt = now;
    return { ...row };
  }
}
