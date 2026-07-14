/**
 * Server-authoritative operational controls (Phase 8).
 * DB-backed singleton with CAS version; denylist; operator events.
 */

import {
  OperationalControlsRepository,
  OperatorEventRepository,
  TargetDenylistRepository,
  type DatabaseClient,
  type OperationalControlsPatch,
  type OperationalControlsRecord,
  type DenylistRuleType,
  type TargetDenylistRecord,
} from "@agentlint/database";
import type { Logger } from "../../logger.js";
import {
  matchDenylist,
  normalizeHostnameForDenylist,
  normalizeOriginForDenylist,
  type DenylistMatchResult,
} from "./denylist-match.js";

export type OperationsServiceDeps = {
  db: DatabaseClient;
  logger: Logger;
  /**
   * Startup defaults from environment when DB row missing.
   * Runtime still prefers DB after ensureDefault.
   */
  defaults?: Partial<{
    acceptNewFreeAudits: boolean;
    acceptNewPaidAudits: boolean;
    executeQueuedAudits: boolean;
    aiEnrichmentEnabled: boolean;
    paymentIntakeEnabled: boolean;
    maintenanceMessage: string | null;
  }>;
  /** Short cache TTL for hot-path control reads (ms). Default 2000. */
  cacheTtlMs?: number;
};

export type ControlsView = OperationalControlsRecord;

const ALLOWED_PATCH_KEYS = new Set([
  "acceptNewFreeAudits",
  "acceptNewPaidAudits",
  "executeQueuedAudits",
  "aiEnrichmentEnabled",
  "paymentIntakeEnabled",
  "maintenanceMessage",
]);

export class OperationsService {
  private readonly controls: OperationalControlsRepository;
  private readonly denylist: TargetDenylistRepository;
  private readonly events: OperatorEventRepository;
  private cache: { value: ControlsView; expiresAt: number } | null = null;
  /** Informational denylist cache only (security checks always re-load from DB). */
  private denylistCache: { value: TargetDenylistRecord[]; expiresAt: number } | null = null;
  private readonly cacheTtlMs: number;

  constructor(private readonly deps: OperationsServiceDeps) {
    this.controls = new OperationalControlsRepository(deps.db.db);
    this.denylist = new TargetDenylistRepository(deps.db.db);
    this.events = new OperatorEventRepository(deps.db.db);
    this.cacheTtlMs = deps.cacheTtlMs ?? 2_000;
  }

  async init(): Promise<ControlsView> {
    const row = await this.controls.ensureDefault();
    this.cache = { value: row, expiresAt: Date.now() + this.cacheTtlMs };
    return row;
  }

  async getControls(options?: { bypassCache?: boolean }): Promise<ControlsView> {
    if (!options?.bypassCache && this.cache && this.cache.expiresAt > Date.now()) {
      return this.cache.value;
    }
    let row = await this.controls.get();
    if (!row) {
      row = await this.controls.ensureDefault();
    }
    this.cache = { value: row, expiresAt: Date.now() + this.cacheTtlMs };
    return row;
  }

  /**
   * CAS patch. expectedVersion required. Invalid keys rejected.
   */
  async updateControls(input: {
    expectedVersion: number;
    patch: OperationalControlsPatch;
    operatorLabel: string;
    requestId?: string;
  }): Promise<{ ok: true; controls: ControlsView } | { ok: false; code: string; message: string }> {
    // Strict known fields only
    for (const key of Object.keys(input.patch)) {
      if (!ALLOWED_PATCH_KEYS.has(key)) {
        return { ok: false, code: "INVALID_CONTROL_FIELD", message: "Unknown control field." };
      }
    }
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      return {
        ok: false,
        code: "INVALID_VERSION",
        message: "expectedVersion must be a positive integer.",
      };
    }

    const before = await this.getControls({ bypassCache: true });
    if (before.version !== input.expectedVersion) {
      await this.events.append({
        eventType: "control_change_rejected",
        operatorLabel: input.operatorLabel,
        requestId: input.requestId,
        objectType: "operational_controls",
        beforeState: { version: before.version },
        afterState: { expectedVersion: input.expectedVersion },
        result: "rejected",
        errorCode: "VERSION_CONFLICT",
      });
      return {
        ok: false,
        code: "VERSION_CONFLICT",
        message: "Control version conflict. Re-read and retry.",
      };
    }

    const updated = await this.controls.updateIfVersion(
      input.expectedVersion,
      input.patch,
      input.operatorLabel,
    );
    if (!updated) {
      await this.events.append({
        eventType: "control_change_rejected",
        operatorLabel: input.operatorLabel,
        requestId: input.requestId,
        objectType: "operational_controls",
        beforeState: { version: before.version },
        afterState: input.patch as Record<string, unknown>,
        result: "rejected",
        errorCode: "VERSION_CONFLICT",
      });
      return {
        ok: false,
        code: "VERSION_CONFLICT",
        message: "Control version conflict. Re-read and retry.",
      };
    }

    this.cache = { value: updated, expiresAt: Date.now() + this.cacheTtlMs };

    await this.events.append({
      eventType: "control_changed",
      operatorLabel: input.operatorLabel,
      requestId: input.requestId,
      objectType: "operational_controls",
      beforeState: {
        acceptNewFreeAudits: before.acceptNewFreeAudits,
        acceptNewPaidAudits: before.acceptNewPaidAudits,
        executeQueuedAudits: before.executeQueuedAudits,
        aiEnrichmentEnabled: before.aiEnrichmentEnabled,
        paymentIntakeEnabled: before.paymentIntakeEnabled,
        maintenanceMessage: before.maintenanceMessage,
        version: before.version,
      },
      afterState: {
        acceptNewFreeAudits: updated.acceptNewFreeAudits,
        acceptNewPaidAudits: updated.acceptNewPaidAudits,
        executeQueuedAudits: updated.executeQueuedAudits,
        aiEnrichmentEnabled: updated.aiEnrichmentEnabled,
        paymentIntakeEnabled: updated.paymentIntakeEnabled,
        maintenanceMessage: updated.maintenanceMessage,
        version: updated.version,
      },
      result: "ok",
    });

    this.deps.logger.info(
      {
        event: "control_changed",
        version: updated.version,
        operatorLabel: input.operatorLabel,
        requestId: input.requestId,
      },
      "Operational controls updated",
    );

    return { ok: true, controls: updated };
  }

  /**
   * Security-critical free intake gate.
   * Always reads authoritative DB state (bypass process cache) so multi-instance
   * pause is immediately effective after PATCH success.
   */
  async assertFreeIntakeAllowed(): Promise<
    { allowed: true } | { allowed: false; retryAfterSeconds: number; message: string }
  > {
    const c = await this.getControls({ bypassCache: true });
    if (!c.acceptNewFreeAudits) {
      return {
        allowed: false,
        retryAfterSeconds: 60,
        message: c.maintenanceMessage || "New free audits are temporarily unavailable.",
      };
    }
    return { allowed: true };
  }

  /**
   * Security-critical paid challenge / payment intake gate (authoritative DB).
   */
  async assertPaidIntakeAllowed(): Promise<
    { allowed: true } | { allowed: false; retryAfterSeconds: number; message: string }
  > {
    const c = await this.getControls({ bypassCache: true });
    if (!c.acceptNewPaidAudits || !c.paymentIntakeEnabled) {
      return {
        allowed: false,
        retryAfterSeconds: 60,
        message: c.maintenanceMessage || "New paid audits are temporarily unavailable.",
      };
    }
    return { allowed: true };
  }

  /** Security-critical execution gate (authoritative DB). */
  async isExecutionEnabled(): Promise<boolean> {
    const c = await this.getControls({ bypassCache: true });
    return c.executeQueuedAudits;
  }

  /** Security-critical AI enrichment gate (authoritative DB). */
  async isAiEnrichmentEnabled(): Promise<boolean> {
    const c = await this.getControls({ bypassCache: true });
    return c.aiEnrichmentEnabled;
  }

  /**
   * Load denylist for security decisions.
   * Security-critical: always authoritative (no process-local denylist cache).
   */
  private async loadDenylistRulesAuthoritative(): Promise<TargetDenylistRecord[]> {
    const rules = await this.denylist.listEnabled();
    // Refresh informational cache for operator list UIs only.
    this.denylistCache = { value: rules, expiresAt: Date.now() + this.cacheTtlMs };
    return rules;
  }

  async checkTargetDenylist(input: {
    hostname: string;
    origin?: string | null;
  }): Promise<DenylistMatchResult> {
    const rules = await this.loadDenylistRulesAuthoritative();
    return matchDenylist(input.hostname, rules, input.origin);
  }

  async addDenylistRule(input: {
    ruleType: DenylistRuleType;
    value: string;
    reasonCode?: string;
    expiresAt?: Date | null;
    operatorLabel: string;
    requestId?: string;
  }): Promise<
    { ok: true; rule: TargetDenylistRecord } | { ok: false; code: string; message: string }
  > {
    let normalized: string;
    if (input.ruleType === "exact_origin") {
      normalized = normalizeOriginForDenylist(input.value);
    } else {
      normalized = normalizeHostnameForDenylist(input.value.replace(/^\./, ""));
    }
    if (!normalized || normalized.length > 253) {
      return { ok: false, code: "INVALID_DENYLIST_VALUE", message: "Invalid denylist value." };
    }

    try {
      const rule = await this.denylist.create({
        ruleType: input.ruleType,
        normalizedValue: normalized,
        reasonCode: input.reasonCode,
        expiresAt: input.expiresAt,
        createdBy: input.operatorLabel,
      });
      this.denylistCache = null;
      await this.events.append({
        eventType: "denylist_rule_added",
        operatorLabel: input.operatorLabel,
        requestId: input.requestId,
        objectType: "target_denylist",
        objectIdHash: rule.id.slice(0, 8),
        afterState: {
          ruleType: rule.ruleType,
          // Safe: normalized hostname only, no credentials
          value: rule.normalizedValue,
          reasonCode: rule.reasonCode,
        },
        result: "ok",
      });
      return { ok: true, rule };
    } catch {
      return {
        ok: false,
        code: "DENYLIST_CREATE_FAILED",
        message: "Could not create denylist rule (duplicate or invalid).",
      };
    }
  }

  async disableDenylistRule(input: {
    id: string;
    operatorLabel: string;
    requestId?: string;
  }): Promise<{ ok: true; rule: TargetDenylistRecord } | { ok: false; code: string }> {
    const before = await this.denylist.findById(input.id);
    if (!before) return { ok: false, code: "NOT_FOUND" };
    const rule = await this.denylist.disable(input.id);
    if (!rule) return { ok: false, code: "NOT_FOUND" };
    this.denylistCache = null;
    await this.events.append({
      eventType: "denylist_rule_disabled",
      operatorLabel: input.operatorLabel,
      requestId: input.requestId,
      objectType: "target_denylist",
      objectIdHash: rule.id.slice(0, 8),
      beforeState: { enabled: before.enabled, ruleType: before.ruleType },
      afterState: { enabled: rule.enabled },
      result: "ok",
    });
    return { ok: true, rule };
  }

  async listDenylist(limit = 100): Promise<TargetDenylistRecord[]> {
    // Prefer short cache for operator list UI only
    if (this.denylistCache && this.denylistCache.expiresAt > Date.now()) {
      return this.denylistCache.value.slice(0, limit);
    }
    const rules = await this.denylist.listAll(limit);
    this.denylistCache = { value: rules, expiresAt: Date.now() + this.cacheTtlMs };
    return rules;
  }

  async appendOperatorEvent(
    input: Parameters<OperatorEventRepository["append"]>[0],
  ): Promise<void> {
    await this.events.append(input);
  }

  async listOperatorEvents(limit = 50) {
    return this.events.listRecent(limit);
  }
}
