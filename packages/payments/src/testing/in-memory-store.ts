/**
 * Lightweight in-memory payment intent store for offline fixtures.
 * Mirrors PaymentIntentRepository CAS semantics without Postgres.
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
    priceVersion: string;
    expiresAt: Date;
  }): MemoryIntent {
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
      auditId: null,
      publicHandle: null,
      safeErrorCode: null,
      priceVersion: input.priceVersion,
      expiresAt: input.expiresAt.toISOString(),
      verifiedAt: null,
      settledAt: null,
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

  casUpdateStatus(params: {
    id: string;
    fromStatus: string;
    toStatus: string;
    authorizationFingerprint?: string | null;
    settlementTxHash?: string | null;
    safeErrorCode?: string | null;
    auditId?: string | null;
    publicHandle?: string | null;
  }): MemoryIntent | null {
    const row = this.rows.get(params.id);
    if (!row || row.status !== params.fromStatus) {
      // allow same-status settlement_pending refresh
      if (!(
        row &&
        params.fromStatus === params.toStatus &&
        params.fromStatus === "settlement_pending"
      )) {
        if (!row || row.status !== params.fromStatus) return null;
      }
    }
    if (row.status !== params.fromStatus && !(params.fromStatus === params.toStatus)) {
      return null;
    }
    const now = new Date().toISOString();
    if (params.authorizationFingerprint) {
      row.authorizationFingerprint = params.authorizationFingerprint;
      this.byAuth.set(params.authorizationFingerprint, row.id);
    }
    if (params.settlementTxHash !== undefined) row.settlementTxHash = params.settlementTxHash;
    if (params.safeErrorCode !== undefined) row.safeErrorCode = params.safeErrorCode;
    if (params.auditId !== undefined) row.auditId = params.auditId;
    if (params.publicHandle !== undefined) row.publicHandle = params.publicHandle;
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
