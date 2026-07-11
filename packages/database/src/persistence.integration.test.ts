import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import pg from "pg";
import { DomainError, DomainErrorCode } from "@agentlint/shared";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabaseClient, type DatabaseClient } from "./client.js";
import { requireSafeTestDatabaseUrl } from "./utils/test-database-safety.js";
import { AuditTargetRepository } from "./repositories/audit-target-repository.js";
import { AuditRepository } from "./repositories/audit-repository.js";
import { AuditRunRepository } from "./repositories/audit-run-repository.js";
import { FindingRepository } from "./repositories/finding-repository.js";
import { ReportRepository } from "./repositories/report-repository.js";
import { PaymentEventRepository } from "./repositories/payment-event-repository.js";
import { AiEnrichmentRepository } from "./repositories/ai-enrichment-repository.js";
import { UsageEventRepository } from "./repositories/usage-event-repository.js";
import { ReportPersistenceService } from "./services/report-persistence-service.js";
import { compareWithPreviousCompleted } from "./services/re-audit-comparison-service.js";
import {
  hashBadgeToken,
  hashIdempotencyKey,
  hashRequestFingerprint,
  hashTarget,
} from "./utils/hashing.js";
import type { ReportJsonSnapshot } from "@agentlint/shared";

const HASH_SECRET = "test-persistence-hash-secret-32chars!!";

function migrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidate = join(here, "..", "migrations");
  if (!existsSync(candidate)) {
    throw new Error("migrations folder missing — run db:generate");
  }
  return candidate;
}

async function ensureTestDatabaseExists(adminUrl: string, testDbName: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
  try {
    const exists = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [testDbName]);
    if (exists.rowCount === 0) {
      await pool.query(`CREATE DATABASE ${testDbName}`);
    }
  } finally {
    await pool.end();
  }
}

describe("persistence integration (PostgreSQL)", () => {
  let client: DatabaseClient;
  let testUrl: string;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    const defaultTest =
      process.env.TEST_DATABASE_URL ??
      "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_test";
    testUrl = requireSafeTestDatabaseUrl(defaultTest);

    const adminUrl =
      process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint";
    await ensureTestDatabaseExists(adminUrl, "agentlint_test");

    // Migrate empty/test DB
    const migratePool = new pg.Pool({ connectionString: testUrl, max: 1 });
    try {
      await migrate(drizzle(migratePool), { migrationsFolder: migrationsFolder() });
    } finally {
      await migratePool.end();
    }

    client = createDatabaseClient({ connectionString: testUrl, max: 5 });
  }, 120_000);

  afterAll(async () => {
    await client?.close();
  });

  beforeEach(async () => {
    // Truncate only the isolated test database
    await client.db.execute(sql`
      TRUNCATE TABLE
        usage_events,
        ownership_challenges,
        ai_enrichments,
        payment_events,
        reports,
        findings,
        audit_runs,
        audits,
        audit_targets
      RESTART IDENTITY CASCADE
    `);
  });

  async function createCompletedAudit(suffix = randomUUID().slice(0, 8)) {
    const targets = new AuditTargetRepository(client.db);
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const url = `https://example.com/api/agent-${suffix}`;
    const { target } = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
      targetHash: hashTarget(url),
    });
    const fingerprint = hashRequestFingerprint(`fp:${suffix}`);
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: fingerprint,
      inputSnapshot: {
        targetUrl: url,
        auditMode: "passive_public",
        source: "web",
      },
    });
    await audits.markRunning(audit.id);
    const completed = await audits.markCompleted(audit.id, {
      overallScore: 70,
      grade: "C",
      scoreVersion: "score-v1",
      engineVersion: "test",
      scoreBreakdown: {
        reliability: 18,
        apiCorrectness: 14,
        securityHygiene: 14,
        agentUsability: 12,
        marketplaceReadiness: 12,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
    });
    return { target, audit: completed, fingerprint, url };
  }

  function sampleReport(auditId: string, url: string): ReportJsonSnapshot {
    return {
      schemaVersion: "report-v1",
      auditId,
      generatedAt: new Date().toISOString(),
      scoreVersion: "score-v1",
      engineVersion: "test",
      status: "completed",
      overallScore: 70,
      grade: "C",
      scoreBreakdown: {
        reliability: 18,
        apiCorrectness: 14,
        securityHygiene: 14,
        agentUsability: 12,
        marketplaceReadiness: 12,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
      target: { hostname: "example.com", displayUrl: url },
      input: {
        targetUrl: url,
        auditMode: "passive_public",
        source: "web",
      },
      findings: [],
      limitations: ["integration test"],
      metrics: { sampleCount: 0, medianTotalMs: null, p95TotalMs: null },
      aiEnrichment: { status: "skipped" },
      visibility: "unlisted",
    };
  }

  it("creates and deduplicates targets by hash", async () => {
    const targets = new AuditTargetRepository(client.db);
    const url = "https://example.com/api/dedupe";
    const a = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
      targetHash: hashTarget(url),
    });
    const b = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
      targetHash: hashTarget(url),
    });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(a.target.id).toBe(b.target.id);
  });

  it("creates audits and enforces idempotency", async () => {
    const targets = new AuditTargetRepository(client.db);
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const url = "https://example.com/api/idem";
    const { target } = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
    });
    const fingerprint = hashRequestFingerprint("same-request");
    const key = "client-idem-key-1";

    const first = await audits.createIdempotently({
      targetId: target.id,
      source: "okx_a2mcp",
      auditMode: "passive_public",
      requestFingerprint: fingerprint,
      idempotencyKey: key,
      inputSnapshot: {
        targetUrl: url,
        auditMode: "passive_public",
        source: "okx_a2mcp",
      },
    });
    const second = await audits.createIdempotently({
      targetId: target.id,
      source: "okx_a2mcp",
      auditMode: "passive_public",
      requestFingerprint: fingerprint,
      idempotencyKey: key,
      inputSnapshot: {
        targetUrl: url,
        auditMode: "passive_public",
        source: "okx_a2mcp",
      },
    });

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.audit.id).toBe(first.audit.id);
    expect(first.audit.idempotencyKeyHash).toBe(hashIdempotencyKey(HASH_SECRET, key));
    expect(first.audit.idempotencyKeyHash).not.toContain(key);

    await expect(
      audits.createIdempotently({
        targetId: target.id,
        source: "okx_a2mcp",
        auditMode: "passive_public",
        requestFingerprint: hashRequestFingerprint("different"),
        idempotencyKey: key,
        inputSnapshot: {
          targetUrl: url,
          auditMode: "passive_public",
          source: "okx_a2mcp",
        },
      }),
    ).rejects.toMatchObject({ code: DomainErrorCode.IDEMPOTENCY_CONFLICT });
  });

  it("inserts runs and findings with constraints", async () => {
    const { audit } = await createCompletedAudit("runs");
    const runs = new AuditRunRepository(client.db);
    const findings = new FindingRepository(client.db);

    await runs.insertMany([
      {
        auditId: audit.id,
        sampleIndex: 0,
        statusCode: 200,
        responseBytes: 100,
        totalMs: 40,
        responseShape: { rootType: "object", isJson: true },
        redirectChain: [{ url: "https://example.com/api" }],
      },
    ]);
    const listed = await runs.findByAuditId(audit.id);
    expect(listed).toHaveLength(1);

    await findings.insertMany([
      {
        auditId: audit.id,
        findingKey: "http.reachable",
        checkId: "http.reachable",
        severity: "info",
        category: "reliability",
        title: "Reachable",
        summary: "ok",
        evidence: [{ label: "status", value: "200", redacted: false }],
        remediation: "n/a",
        penalty: 0,
        confidence: "high",
        source: "deterministic",
        references: [],
      },
    ]);
    expect(await findings.findByAuditId(audit.id)).toHaveLength(1);

    await expect(
      runs.insertMany([
        {
          auditId: audit.id,
          sampleIndex: 0,
          statusCode: 200,
        },
      ]),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it("finalizes report immutably and supports visibility update", async () => {
    const { audit, url } = await createCompletedAudit("report");
    const service = new ReportPersistenceService({ client, hashSecret: HASH_SECRET });
    const first = await service.finalizeReport(audit.id, sampleReport(audit.id, url));
    expect(first.report.publicSlug.length).toBeGreaterThanOrEqual(22);
    expect(first.badgeToken.length).toBeGreaterThanOrEqual(30);
    expect(first.report.badgeTokenHash).toBe(hashBadgeToken(HASH_SECRET, first.badgeToken));
    expect(first.report.badgeTokenHash).not.toBe(first.badgeToken);

    await expect(
      service.finalizeReport(audit.id, sampleReport(audit.id, url)),
    ).rejects.toMatchObject({ code: DomainErrorCode.REPORT_ALREADY_FINALIZED });

    const reports = new ReportRepository(client.db, HASH_SECRET);
    const bySlug = await reports.findByPublicSlug(first.report.publicSlug);
    expect(bySlug?.id).toBe(first.report.id);

    const updated = await service.updateVisibility(audit.id, "public");
    expect(updated.visibility).toBe("public");
    expect(updated.reportJson.overallScore).toBe(70);
  });

  it("rejects invalid state transitions", async () => {
    const { audit } = await createCompletedAudit("state");
    const audits = new AuditRepository(client.db, HASH_SECRET);
    await expect(audits.markRunning(audit.id)).rejects.toMatchObject({
      code: DomainErrorCode.INVALID_STATE_TRANSITION,
    });
  });

  it("supports re-audit comparison without overwriting history", async () => {
    const targets = new AuditTargetRepository(client.db);
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const findings = new FindingRepository(client.db);
    const url = "https://example.com/api/reaudit";
    const { target } = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
    });

    const a1 = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint("r1"),
      inputSnapshot: { targetUrl: url, auditMode: "passive_public", source: "web" },
    });
    await audits.markRunning(a1.id);
    await audits.markCompleted(a1.id, {
      overallScore: 60,
      grade: "D",
      scoreVersion: "score-v1",
      engineVersion: "test",
      scoreBreakdown: {
        reliability: 15,
        apiCorrectness: 12,
        securityHygiene: 12,
        agentUsability: 10,
        marketplaceReadiness: 11,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
    });
    await findings.insertMany([
      {
        auditId: a1.id,
        findingKey: "old.key",
        checkId: "old",
        severity: "medium",
        category: "reliability",
        title: "Old",
        summary: "old",
        evidence: [{ label: "x", value: "1", redacted: false }],
        remediation: "fix",
        penalty: 5,
        confidence: "high",
        source: "deterministic",
        references: [],
      },
      {
        auditId: a1.id,
        findingKey: "shared.key",
        checkId: "shared",
        severity: "low",
        category: "reliability",
        title: "Shared",
        summary: "shared",
        evidence: [{ label: "x", value: "1", redacted: false }],
        remediation: "ok",
        penalty: 1,
        confidence: "high",
        source: "deterministic",
        references: [],
      },
    ]);

    const a2 = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint("r2"),
      inputSnapshot: { targetUrl: url, auditMode: "passive_public", source: "web" },
    });
    await audits.markRunning(a2.id);
    await audits.markCompleted(a2.id, {
      overallScore: 75,
      grade: "C",
      scoreVersion: "score-v1",
      engineVersion: "test",
      scoreBreakdown: {
        reliability: 18,
        apiCorrectness: 15,
        securityHygiene: 15,
        agentUsability: 13,
        marketplaceReadiness: 14,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
    });
    await findings.insertMany([
      {
        auditId: a2.id,
        findingKey: "shared.key",
        checkId: "shared",
        severity: "low",
        category: "reliability",
        title: "Shared",
        summary: "shared",
        evidence: [{ label: "x", value: "1", redacted: false }],
        remediation: "ok",
        penalty: 1,
        confidence: "high",
        source: "deterministic",
        references: [],
      },
      {
        auditId: a2.id,
        findingKey: "new.key",
        checkId: "new",
        severity: "info",
        category: "agent_usability",
        title: "New",
        summary: "new",
        evidence: [{ label: "x", value: "1", redacted: false }],
        remediation: "n/a",
        penalty: 0,
        confidence: "medium",
        source: "deterministic",
        references: [],
      },
    ]);

    const comparison = await compareWithPreviousCompleted(client.db, HASH_SECRET, a2.id);
    expect(comparison.previousAuditId).toBe(a1.id);
    expect(comparison.scoreDelta).toBe(15);
    expect(comparison.resolvedFindingKeys).toEqual(["old.key"]);
    expect(comparison.newFindingKeys).toEqual(["new.key"]);
    expect(comparison.unchangedFindingKeys).toEqual(["shared.key"]);

    const stillThere = await audits.findById(a1.id);
    expect(stillThere?.overallScore).toBe(60);
  });

  it("enforces check constraints on score and non-negative values", async () => {
    const { audit } = await createCompletedAudit("checks");
    await expect(
      client.db.execute(sql`UPDATE audits SET overall_score = 101 WHERE id = ${audit.id}`),
    ).rejects.toThrow();

    await expect(
      client.db.execute(sql`
        INSERT INTO audit_runs (audit_id, sample_index, total_ms)
        VALUES (${audit.id}, 0, -1)
      `),
    ).rejects.toThrow();
  });

  it("stores payment and AI metadata without raw secrets", async () => {
    const { audit } = await createCompletedAudit("pay");
    const payments = new PaymentEventRepository(client.db, HASH_SECRET);
    const ai = new AiEnrichmentRepository(client.db);
    const usage = new UsageEventRepository(client.db);

    const pay = await payments.create({
      auditId: audit.id,
      provider: "okx_x402",
      network: "eip155:196",
      asset: "USDT",
      amount: "0.010000000000000000",
      recipient: "0x0000000000000000000000000000000000000001",
      paymentReference: "raw-payment-proof-should-not-persist",
      status: "not_required",
    });
    expect(pay.paymentReferenceHash).not.toContain("raw-payment");
    expect(pay.amount).toContain("0.01");
    expect(typeof pay.amount).toBe("string");

    const enrichment = await ai.create({
      auditId: audit.id,
      provider: "deepseek",
      model: "deepseek-v4-flash",
      status: "skipped",
    });
    expect(enrichment.status).toBe("skipped");

    const event = await usage.append({
      auditId: audit.id,
      eventName: "audit.completed",
      properties: { source: "test" },
    });
    expect(event.eventName).toBe("audit.completed");
  });

  it("allows multiple payment events per audit (1:N) and rejects duplicate payment_reference_hash", async () => {
    const { audit } = await createCompletedAudit("pay-multi");
    const payments = new PaymentEventRepository(client.db, HASH_SECRET);

    const first = await payments.create({
      auditId: audit.id,
      provider: "okx_x402",
      network: "eip155:196",
      asset: "USDT",
      amount: "0.010000000000000000",
      recipient: "0x0000000000000000000000000000000000000001",
      paymentReference: "payment-ref-unique-1",
      status: "pending",
    });
    const second = await payments.create({
      auditId: audit.id,
      provider: "okx_x402",
      network: "eip155:196",
      asset: "ETH",
      amount: "0.001000000000000000",
      recipient: "0x0000000000000000000000000000000000000001",
      paymentReference: "payment-ref-unique-2",
      status: "failed",
    });

    expect(first.id).not.toBe(second.id);
    expect(first.auditId).toBe(audit.id);
    expect(second.auditId).toBe(audit.id);

    const listed = await client.db.execute(sql`
      SELECT count(*)::int AS c FROM payment_events WHERE audit_id = ${audit.id}
    `);
    expect(Number((listed.rows[0] as { c: number }).c)).toBe(2);

    await expect(
      payments.create({
        auditId: audit.id,
        provider: "okx_x402",
        network: "eip155:196",
        asset: "USDT",
        amount: "0.010000000000000000",
        recipient: "0x0000000000000000000000000000000000000001",
        paymentReference: "payment-ref-unique-1",
        status: "pending",
      }),
    ).rejects.toMatchObject({ code: DomainErrorCode.DUPLICATE_PAYMENT_REFERENCE });
  });

  it("rolls back transaction when a child insert fails", async () => {
    const targets = new AuditTargetRepository(client.db);
    const url = "https://example.com/api/tx";
    const { target } = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
    });

    await expect(
      client.transaction(async (tx) => {
        const audits = new AuditRepository(tx, HASH_SECRET);
        const runs = new AuditRunRepository(tx);
        const audit = await audits.create({
          targetId: target.id,
          source: "internal",
          auditMode: "passive_public",
          requestFingerprint: hashRequestFingerprint("tx-fail"),
          inputSnapshot: {
            targetUrl: url,
            auditMode: "passive_public",
            source: "internal",
          },
        });
        await runs.insertMany([
          { auditId: audit.id, sampleIndex: 0, totalMs: 10 },
          { auditId: audit.id, sampleIndex: 0, totalMs: 11 },
        ]);
      }),
    ).rejects.toBeTruthy();

    const audits = new AuditRepository(client.db, HASH_SECRET);
    // fingerprint unique enough — should not exist after rollback
    const all = await client.db.execute(sql`SELECT count(*)::int AS c FROM audits`);
    const count = Number((all.rows[0] as { c: number }).c);
    expect(count).toBe(0);
    void audits;
  });

  it("has required tables after migration", async () => {
    const result = await client.db.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    const names = result.rows.map((r) => (r as { table_name: string }).table_name);
    for (const required of [
      "audit_targets",
      "audits",
      "audit_runs",
      "findings",
      "reports",
      "payment_events",
      "ai_enrichments",
      "ownership_challenges",
      "usage_events",
    ]) {
      expect(names).toContain(required);
    }
  });
});
