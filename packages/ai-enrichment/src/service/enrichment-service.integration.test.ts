/**
 * Integration tests: AI enrichment persistence against PostgreSQL.
 * Uses mock provider only — no internet, no real DeepSeek key.
 *
 * Phase 5 final closure:
 * - Production enrich({ auditId }) loads immutable report from DB only.
 * - Atomic cross-process claim with lease (two services, two clients).
 * - Stale pending recovery.
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import pg from "pg";
import {
  AiEnrichmentRepository,
  AuditRepository,
  AuditTargetRepository,
  ReportRepository,
  createDatabaseClient,
  hashRequestFingerprint,
  hashTarget,
  requireSafeTestDatabaseUrl,
  type DatabaseClient,
} from "@agentlint/database";
import type { ReportJsonSnapshot } from "@agentlint/shared";
import { AiErrorCode } from "../contracts/error-codes.js";
import { createMockProvider } from "../provider/mock-provider.js";
import { AiEnrichmentService } from "./enrichment-service.js";
import type { AiEnrichmentConfig } from "./config.js";

const HASH_SECRET = "test-persistence-hash-secret-32chars!!";

function migrationsFolder(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidate = join(here, "..", "..", "..", "database", "migrations");
  if (!existsSync(candidate)) {
    throw new Error(`migrations folder missing at ${candidate}`);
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

function enabledConfig(overrides: Partial<AiEnrichmentConfig> = {}): AiEnrichmentConfig {
  return {
    enabled: true,
    apiKey: "test-not-used-with-mock",
    baseUrl: "https://api.deepseek.com",
    model: "mock-deepseek-v4-flash",
    timeoutMs: 2000,
    totalDeadlineMs: 30_000,
    maxInputBytes: 24_000,
    maxOutputTokens: 1800,
    maxRetries: 1,
    maxEstimatedCostUsd: null,
    ...overrides,
  };
}

function disabledConfig(): AiEnrichmentConfig {
  return enabledConfig({ enabled: false, apiKey: "" });
}

describe("AI enrichment integration (PostgreSQL + mock provider)", () => {
  let client: DatabaseClient;
  let clientB: DatabaseClient;
  let testUrl: string;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    const defaultTest =
      process.env.AI_TEST_DATABASE_URL ??
      "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_ai_test";
    testUrl = requireSafeTestDatabaseUrl(defaultTest);

    const adminUrl =
      process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint";
    await ensureTestDatabaseExists(adminUrl, "agentlint_ai_test");

    const migratePool = new pg.Pool({ connectionString: testUrl, max: 1 });
    try {
      await migrate(drizzle(migratePool), { migrationsFolder: migrationsFolder() });
    } finally {
      await migratePool.end();
    }

    client = createDatabaseClient({ connectionString: testUrl, max: 5 });
    clientB = createDatabaseClient({ connectionString: testUrl, max: 5 });
  }, 120_000);

  afterAll(async () => {
    await client?.close();
    await clientB?.close();
  });

  beforeEach(async () => {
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

  async function seedCompletedAuditWithReport(suffix = randomUUID().slice(0, 8)): Promise<{
    auditId: string;
    report: ReportJsonSnapshot;
    reportJsonBefore: string;
    score: number;
    grade: string;
    findingCount: number;
  }> {
    const targets = new AuditTargetRepository(client.db);
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const reports = new ReportRepository(client.db, HASH_SECRET);
    const url = `https://example.com/api/ai-${suffix}`;
    const { target } = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
      targetHash: hashTarget(url),
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint(`ai-fp:${suffix}`),
      inputSnapshot: {
        targetUrl: url,
        auditMode: "passive_public",
        source: "web",
      },
    });
    await audits.markRunning(audit.id);
    const completed = await audits.markCompleted(audit.id, {
      overallScore: 65,
      grade: "D",
      scoreVersion: "score-v1.1",
      engineVersion: "audit-engine-v1",
      scoreBreakdown: {
        reliability: 100,
        apiCorrectness: 70,
        securityHygiene: 100,
        agentUsability: 95,
        marketplaceReadiness: 95,
        capsApplied: ["invalid_json_max_65"],
        scoreVersion: "score-v1.1",
      },
    });

    const report: ReportJsonSnapshot = {
      schemaVersion: "report-v1",
      auditId: completed.id,
      generatedAt: "2026-07-12T12:00:00.000Z",
      scoreVersion: "score-v1.1",
      engineVersion: "audit-engine-v1",
      status: "completed",
      overallScore: 65,
      grade: "D",
      scoreBreakdown: {
        reliability: 100,
        apiCorrectness: 70,
        securityHygiene: 100,
        agentUsability: 95,
        marketplaceReadiness: 95,
        capsApplied: ["invalid_json_max_65"],
        scoreVersion: "score-v1.1",
      },
      target: { hostname: "example.com", displayUrl: url },
      input: {
        targetUrl: url,
        auditMode: "passive_public",
        source: "web",
      },
      findings: [
        {
          findingKey: "response.json.valid.v1:sample_0",
          checkId: "response.json.valid.v1",
          severity: "high",
          category: "api_correctness",
          title: "Invalid JSON when JSON expected",
          summary: "Body could not be parsed as JSON.",
          evidence: [{ label: "parse", value: "failed", redacted: false }],
          remediation: "Return valid JSON.",
          penalty: 15,
          confidence: "high",
          source: "deterministic",
          references: [],
        },
      ],
      limitations: ["Integration test snapshot; not a live target audit."],
      metrics: { sampleCount: 3, medianTotalMs: 40, p95TotalMs: null },
      aiEnrichment: { status: "skipped" },
      visibility: "unlisted",
    };

    await reports.finalize({
      auditId: completed.id,
      reportSnapshot: report,
      visibility: "unlisted",
      publish: false,
    });

    const stored = await reports.findByAuditId(completed.id);
    if (!stored) throw new Error("report missing after finalize");
    const reportJsonBefore = JSON.stringify(stored.reportJson);

    return {
      auditId: completed.id,
      report,
      reportJsonBefore,
      score: completed.overallScore!,
      grade: completed.grade!,
      findingCount: report.findings.length,
    };
  }

  function service(
    dbClient: DatabaseClient,
    provider = createMockProvider(),
    overrides: {
      config?: AiEnrichmentConfig;
      claimLeaseMs?: number;
      now?: () => Date;
      disableProcessLocalCoalesce?: boolean;
    } = {},
  ): { svc: AiEnrichmentService; provider: ReturnType<typeof createMockProvider> } {
    const svc = new AiEnrichmentService({
      db: dbClient.db,
      hashSecret: HASH_SECRET,
      provider,
      config: overrides.config ?? enabledConfig(),
      retryDelayMs: 0,
      claimLeaseMs: overrides.claimLeaseMs ?? 120_000,
      now: overrides.now,
      disableProcessLocalCoalesce: overrides.disableProcessLocalCoalesce ?? false,
    });
    return { svc, provider };
  }

  it("enriches a completed deterministic audit and persists validated output", async () => {
    const seeded = await seedCompletedAuditWithReport("ok");
    const { svc, provider } = service(client);

    const result = await svc.enrich({ auditId: seeded.auditId });

    expect(result.record.status).toBe("completed");
    expect(result.providerCalled).toBe(true);
    expect(result.claimed).toBe(true);
    expect(result.reusedExisting).toBe(false);
    expect(result.record.validatedOutput?.schemaVersion).toBe("ai-enrichment-v1");
    expect(result.record.validatedOutput?.topPriorities[0]?.findingKey).toBe(
      "response.json.valid.v1:sample_0",
    );
    expect(result.record.errorCode).toBeNull();
    expect(provider.callCount).toBe(1);

    const row = await client.db.execute(sql`
      SELECT validated_output, error_code, provider, model, claimed_at, lease_expires_at
      FROM ai_enrichments WHERE audit_id = ${seeded.auditId}
    `);
    const stored = row.rows[0] as {
      validated_output: unknown;
      error_code: string | null;
      provider: string;
      model: string;
      claimed_at: unknown;
      lease_expires_at: unknown;
    };
    const asJson = JSON.stringify(stored);
    expect(asJson).not.toMatch(/<<<UNTRUSTED_AUDIT_DATA>>>/);
    expect(asJson).not.toMatch(/"choices"/);
    expect(asJson).not.toMatch(/sk-/);
    // Terminal status clears lease
    expect(stored.claimed_at).toBeNull();
    expect(stored.lease_expires_at).toBeNull();
  });

  it("ignores fabricated caller report — AI input comes only from DB snapshot", async () => {
    const seeded = await seedCompletedAuditWithReport("fab");
    const provider = createMockProvider();
    let capturedInput: { overallScore?: number; grade?: string; findingKeys?: string[] } | null =
      null;
    const originalComplete = provider.complete.bind(provider);
    provider.complete = async (req) => {
      capturedInput = {
        overallScore: req.input?.overallScore,
        grade: req.input?.grade,
        findingKeys: req.input?.findings.map((f) => f.findingKey),
      };
      return originalComplete(req);
    };
    const { svc } = service(client, provider);

    // Production API accepts only auditId — a fabricated snapshot cannot be passed.
    // If it were used, score/grade/keys would match the fabricated values below.
    const fabricated: ReportJsonSnapshot = {
      ...seeded.report,
      overallScore: 100,
      grade: "A",
      findings: [
        {
          findingKey: "fabricated.finding.v1:fake",
          checkId: "fabricated.finding.v1",
          severity: "critical",
          category: "security_hygiene",
          title: "Fabricated",
          summary: "Should never reach provider",
          evidence: [{ label: "x", value: "secret", redacted: false }],
          remediation: "n/a",
          penalty: 50,
          confidence: "high",
          source: "deterministic",
          references: [],
        },
      ],
    };
    void fabricated;

    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("completed");
    expect(result.record.validatedOutput?.topPriorities[0]?.findingKey).toBe(
      "response.json.valid.v1:sample_0",
    );
    expect(JSON.stringify(result.record.validatedOutput)).not.toMatch(/fabricated\.finding/);
    expect(provider.callCount).toBe(1);

    // Provider saw exactly the persisted immutable report (65/D), not fabricated 100/A.
    expect(capturedInput).not.toBeNull();
    expect(capturedInput?.overallScore).toBe(65);
    expect(capturedInput?.grade).toBe("D");
    expect(capturedInput?.findingKeys).toEqual(["response.json.valid.v1:sample_0"]);
    expect(capturedInput?.findingKeys).not.toContain("fabricated.finding.v1:fake");

    const reports = new ReportRepository(client.db, HASH_SECRET);
    const reportAfter = await reports.findByAuditId(seeded.auditId);
    expect(reportAfter?.reportJson.overallScore).toBe(65);
    expect(reportAfter?.reportJson.grade).toBe("D");
  });

  it("rejects missing report without provider call", async () => {
    const targets = new AuditTargetRepository(client.db);
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const url = "https://example.com/api/ai-noreport";
    const { target } = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
      targetHash: hashTarget(url),
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint("ai-fp:noreport"),
      inputSnapshot: { targetUrl: url, auditMode: "passive_public", source: "web" },
    });
    await audits.markRunning(audit.id);
    await audits.markCompleted(audit.id, {
      overallScore: 65,
      grade: "D",
      scoreVersion: "score-v1.1",
      engineVersion: "audit-engine-v1",
      scoreBreakdown: {
        reliability: 100,
        apiCorrectness: 70,
        securityHygiene: 100,
        agentUsability: 95,
        marketplaceReadiness: 95,
        capsApplied: [],
        scoreVersion: "score-v1.1",
      },
    });

    const provider = createMockProvider();
    const { svc } = service(client, provider);
    await expect(svc.enrich({ auditId: audit.id })).rejects.toMatchObject({
      code: AiErrorCode.AI_REPORT_NOT_FOUND,
    });
    expect(provider.callCount).toBe(0);
  });

  it("rejects non-completed audit without provider call", async () => {
    const targets = new AuditTargetRepository(client.db);
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const url = "https://example.com/api/ai-pending";
    const { target } = await targets.createOrGet({
      normalizedUrl: url,
      hostname: "example.com",
      targetHash: hashTarget(url),
    });
    const audit = await audits.create({
      targetId: target.id,
      source: "web",
      auditMode: "passive_public",
      requestFingerprint: hashRequestFingerprint("ai-fp:pending"),
      inputSnapshot: { targetUrl: url, auditMode: "passive_public", source: "web" },
    });

    const provider = createMockProvider();
    const { svc } = service(client, provider);
    await expect(svc.enrich({ auditId: audit.id })).rejects.toMatchObject({
      code: AiErrorCode.AI_AUDIT_NOT_COMPLETED,
    });
    expect(provider.callCount).toBe(0);
  });

  it("rejects unknown auditId without provider call", async () => {
    const provider = createMockProvider();
    const { svc } = service(client, provider);
    await expect(svc.enrich({ auditId: randomUUID() })).rejects.toMatchObject({
      code: AiErrorCode.AI_AUDIT_NOT_FOUND,
    });
    expect(provider.callCount).toBe(0);
  });

  it("rejects audit/report ID mismatch without provider call", async () => {
    const seeded = await seedCompletedAuditWithReport("mismatch");
    const foreignAuditId = randomUUID();
    // Corrupt persisted snapshot auditId while row still belongs to seeded audit.
    await client.db.execute(sql`
      UPDATE reports
      SET report_json = jsonb_set(
        report_json,
        '{auditId}',
        to_jsonb(${foreignAuditId}::text)
      )
      WHERE audit_id = ${seeded.auditId}
    `);

    const provider = createMockProvider();
    const { svc } = service(client, provider);
    await expect(svc.enrich({ auditId: seeded.auditId })).rejects.toMatchObject({
      code: AiErrorCode.AI_REPORT_AUDIT_MISMATCH,
    });
    expect(provider.callCount).toBe(0);

    const count = await client.db.execute(sql`
      SELECT count(*)::int AS c FROM ai_enrichments WHERE audit_id = ${seeded.auditId}
    `);
    expect(Number((count.rows[0] as { c: number }).c)).toBe(0);
  });

  it("leaves deterministic score, grade, findings, and immutable report unchanged", async () => {
    const seeded = await seedCompletedAuditWithReport("immut");
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const reports = new ReportRepository(client.db, HASH_SECRET);
    const { svc } = service(client);

    await svc.enrich({ auditId: seeded.auditId });

    const auditAfter = await audits.findById(seeded.auditId);
    expect(auditAfter?.overallScore).toBe(seeded.score);
    expect(auditAfter?.grade).toBe(seeded.grade);

    const reportAfter = await reports.findByAuditId(seeded.auditId);
    expect(JSON.stringify(reportAfter?.reportJson)).toBe(seeded.reportJsonBefore);
    expect(reportAfter?.reportJson.overallScore).toBe(65);
    expect(reportAfter?.reportJson.grade).toBe("D");
    expect(reportAfter?.reportJson.findings.length).toBe(seeded.findingCount);
  });

  it("marks failed on malformed provider output without changing the report", async () => {
    const seeded = await seedCompletedAuditWithReport("mal");
    const reports = new ReportRepository(client.db, HASH_SECRET);
    const provider = createMockProvider({ behavior: { kind: "malformed_json" } });
    const { svc } = service(client, provider);

    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("failed");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_CONTENT_JSON_INVALID);
    expect(result.record.validatedOutput).toBeNull();

    const reportAfter = await reports.findByAuditId(seeded.auditId);
    expect(JSON.stringify(reportAfter?.reportJson)).toBe(seeded.reportJsonBefore);
  });

  it("fails on hallucinated findingKey", async () => {
    const seeded = await seedCompletedAuditWithReport("hall");
    const provider = createMockProvider({ behavior: { kind: "hallucinated_key" } });
    const { svc } = service(client, provider);
    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("failed");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_UNKNOWN_FINDING_KEY);
  });

  it("fails on provider timeout", async () => {
    const seeded = await seedCompletedAuditWithReport("to");
    const provider = createMockProvider({ behavior: { kind: "timeout" } });
    const { svc } = service(client, provider, {
      config: enabledConfig({ maxRetries: 0 }),
    });
    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("failed");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_TIMEOUT);
  });

  it("retries once on 429 then completes", async () => {
    const seeded = await seedCompletedAuditWithReport("429");
    const provider = createMockProvider({
      behavior: { kind: "rate_limit_then_success", failTimes: 1 },
    });
    const { svc } = service(client, provider, {
      config: enabledConfig({ maxRetries: 1 }),
    });
    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("completed");
    expect(provider.callCount).toBe(2);
  });

  it("cross-process concurrency: two services/clients call provider once", async () => {
    const seeded = await seedCompletedAuditWithReport("race");
    // Shared mock so callCount is global across both "workers"
    const provider = createMockProvider();
    // Slow first complete slightly so both race the claim
    let resolveGate: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      resolveGate = r;
    });
    let entered = 0;
    const originalComplete = provider.complete.bind(provider);
    provider.complete = async (req) => {
      entered += 1;
      if (entered === 1) {
        // Allow the sibling to attempt claim while first holds work
        resolveGate?.();
        await new Promise((r) => setTimeout(r, 30));
      }
      return originalComplete(req);
    };

    const a = new AiEnrichmentService({
      db: client.db,
      hashSecret: HASH_SECRET,
      provider,
      config: enabledConfig(),
      retryDelayMs: 0,
      disableProcessLocalCoalesce: true,
    });
    const b = new AiEnrichmentService({
      db: clientB.db,
      hashSecret: HASH_SECRET,
      provider,
      config: enabledConfig(),
      retryDelayMs: 0,
      disableProcessLocalCoalesce: true,
    });

    const p1 = a.enrich({ auditId: seeded.auditId });
    await gate; // first worker has entered provider or is about to
    const p2 = b.enrich({ auditId: seeded.auditId });
    // If second lost claim before first finished, it returns held_by_other pending;
    // poll until first completes then second should see completed.
    const first = await p1;
    let second = await p2;
    if (second.record.status === "pending" && !second.claimed) {
      // Wait for first to finish (already done) and re-read as completed reuse
      second = await b.enrich({ auditId: seeded.auditId });
    }

    expect(first.record.status).toBe("completed");
    expect(second.record.status).toBe("completed");
    expect(first.record.id).toBe(second.record.id);
    // Only the claimed worker may call the provider
    expect(provider.callCount).toBe(1);
    expect([first.claimed, second.claimed].filter(Boolean).length).toBeLessThanOrEqual(1);

    const count = await client.db.execute(sql`
      SELECT count(*)::int AS c FROM ai_enrichments WHERE audit_id = ${seeded.auditId}
    `);
    expect(Number((count.rows[0] as { c: number }).c)).toBe(1);

    const completedRows = await client.db.execute(sql`
      SELECT count(*)::int AS c FROM ai_enrichments
      WHERE audit_id = ${seeded.auditId} AND status = 'completed' AND validated_output IS NOT NULL
    `);
    expect(Number((completedRows.rows[0] as { c: number }).c)).toBe(1);
  });

  it("returns existing completed enrichment without re-calling provider", async () => {
    const seeded = await seedCompletedAuditWithReport("reuse");
    const provider = createMockProvider();
    const { svc } = service(client, provider);

    const first = await svc.enrich({ auditId: seeded.auditId });
    const second = await svc.enrich({ auditId: seeded.auditId });

    expect(first.record.status).toBe("completed");
    expect(second.reusedExisting).toBe(true);
    expect(second.providerCalled).toBe(false);
    expect(second.claimed).toBe(false);
    expect(provider.callCount).toBe(1);
    expect(second.record.id).toBe(first.record.id);
  });

  it("AI disabled → skipped, no provider call", async () => {
    const seeded = await seedCompletedAuditWithReport("off");
    const provider = createMockProvider();
    const { svc } = service(client, provider, { config: disabledConfig() });

    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("skipped");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_DISABLED);
    expect(result.providerCalled).toBe(false);
    expect(provider.callCount).toBe(0);
  });

  it("missing API key while enabled and no mock → config failure, no network", async () => {
    const seeded = await seedCompletedAuditWithReport("nokey");
    const svc = new AiEnrichmentService({
      db: client.db,
      hashSecret: HASH_SECRET,
      config: enabledConfig({ apiKey: "" }),
      retryDelayMs: 0,
    });

    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("failed");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_CONFIG_MISSING_KEY);
    expect(result.providerCalled).toBe(false);
  });

  it("invalid validated_output persistence rolls back to failed safely", async () => {
    const seeded = await seedCompletedAuditWithReport("badout");
    const ai = new AiEnrichmentRepository(client.db);
    await ai.create({
      auditId: seeded.auditId,
      provider: "mock",
      model: "mock",
      status: "pending",
    });

    await expect(
      ai.updateStatus(seeded.auditId, "completed", {
        validatedOutput: {
          schemaVersion: "ai-enrichment-v1",
          executiveSummary: "",
          topPriorities: [],
          strengths: [],
          implementationPlan: [],
          limitationsNote: "",
        } as never,
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });

    const still = await ai.findByAuditId(seeded.auditId);
    expect(still?.status).toBe("pending");
    expect(still?.validatedOutput).toBeNull();
  });

  it("stale pending lease can be reclaimed by another worker", async () => {
    const seeded = await seedCompletedAuditWithReport("stale");
    const ai = new AiEnrichmentRepository(client.db);
    const past = new Date(Date.now() - 60_000);
    await ai.create({
      auditId: seeded.auditId,
      provider: "mock",
      model: "mock",
      status: "pending",
      claimLeaseMs: 1,
    });
    // Force expired lease
    await ai.setLeaseForTests(seeded.auditId, {
      claimedAt: past,
      leaseExpiresAt: past,
    });

    const provider = createMockProvider();
    const { svc } = service(clientB, provider, { disableProcessLocalCoalesce: true });
    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.claimed).toBe(true);
    expect(result.record.status).toBe("completed");
    expect(provider.callCount).toBe(1);
  });

  it("active lease held by other worker is not reclaimed", async () => {
    const seeded = await seedCompletedAuditWithReport("held");
    const ai = new AiEnrichmentRepository(client.db);
    const future = new Date(Date.now() + 120_000);
    await ai.create({
      auditId: seeded.auditId,
      provider: "mock",
      model: "mock",
      status: "pending",
      claimLeaseMs: 120_000,
    });
    await ai.setLeaseForTests(seeded.auditId, {
      claimedAt: new Date(),
      leaseExpiresAt: future,
    });

    const provider = createMockProvider();
    const { svc } = service(clientB, provider, { disableProcessLocalCoalesce: true });
    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.claimed).toBe(false);
    expect(result.providerCalled).toBe(false);
    expect(result.record.status).toBe("pending");
    expect(provider.callCount).toBe(0);
  });

  it("forceRetry atomically reclaims failed enrichment", async () => {
    const seeded = await seedCompletedAuditWithReport("force");
    const providerFail = createMockProvider({ behavior: { kind: "malformed_json" } });
    const { svc: failSvc } = service(client, providerFail);
    const failed = await failSvc.enrich({ auditId: seeded.auditId });
    expect(failed.record.status).toBe("failed");

    const providerOk = createMockProvider();
    const a = new AiEnrichmentService({
      db: client.db,
      hashSecret: HASH_SECRET,
      provider: providerOk,
      config: enabledConfig(),
      retryDelayMs: 0,
      disableProcessLocalCoalesce: true,
    });
    const b = new AiEnrichmentService({
      db: clientB.db,
      hashSecret: HASH_SECRET,
      provider: providerOk,
      config: enabledConfig(),
      retryDelayMs: 0,
      disableProcessLocalCoalesce: true,
    });

    const [r1, r2] = await Promise.all([
      a.enrich({ auditId: seeded.auditId, forceRetry: true }),
      b.enrich({ auditId: seeded.auditId, forceRetry: true }),
    ]);

    const statuses = [r1.record.status, r2.record.status];
    expect(statuses).toContain("completed");
    // At most one claimed provider path
    expect(providerOk.callCount).toBe(1);
    expect([r1.claimed, r2.claimed].filter(Boolean).length).toBe(1);

    const row = await new AiEnrichmentRepository(client.db).findByAuditId(seeded.auditId);
    expect(row?.status).toBe("completed");
    expect(row?.validatedOutput?.schemaVersion).toBe("ai-enrichment-v1");
  });

  it("Phase 4 fixture score targets remain available on report snapshot object", async () => {
    const seeded = await seedCompletedAuditWithReport("p4");
    expect(seeded.score).toBe(65);
    expect(seeded.grade).toBe("D");
    expect(seeded.report.overallScore).toBe(65);
  });

  it("claimForEnrichment returns claimed boolean correctly", async () => {
    const seeded = await seedCompletedAuditWithReport("claimapi");
    const repoA = new AiEnrichmentRepository(client.db);
    const repoB = new AiEnrichmentRepository(clientB.db);

    const c1 = await repoA.claimForEnrichment({
      auditId: seeded.auditId,
      provider: "mock",
      model: "m",
      leaseMs: 60_000,
    });
    expect(c1.claimed).toBe(true);
    expect(c1.reason).toBe("created");
    expect(c1.record.attemptCount).toBe(1);

    const c2 = await repoB.claimForEnrichment({
      auditId: seeded.auditId,
      provider: "mock",
      model: "m",
      leaseMs: 60_000,
    });
    expect(c2.claimed).toBe(false);
    expect(c2.reason).toBe("held_by_other");
  });

  it("fresh pending with active lease is not taken by second worker", async () => {
    const seeded = await seedCompletedAuditWithReport("fresh");
    const repoA = new AiEnrichmentRepository(client.db);
    const repoB = new AiEnrichmentRepository(clientB.db);
    const c1 = await repoA.claimForEnrichment({
      auditId: seeded.auditId,
      provider: "mock",
      model: "m",
      leaseMs: 120_000,
    });
    expect(c1.claimed).toBe(true);
    const c2 = await repoB.claimForEnrichment({
      auditId: seeded.auditId,
      provider: "mock",
      model: "m",
      leaseMs: 120_000,
    });
    expect(c2.claimed).toBe(false);
    expect(c2.reason).toBe("held_by_other");
  });

  it("two workers racing expired lease: only one wins", async () => {
    const seeded = await seedCompletedAuditWithReport("raceexp");
    const ai = new AiEnrichmentRepository(client.db);
    const past = new Date(Date.now() - 60_000);
    await ai.create({
      auditId: seeded.auditId,
      provider: "mock",
      model: "mock",
      status: "pending",
      claimLeaseMs: 1,
    });
    await ai.setLeaseForTests(seeded.auditId, { claimedAt: past, leaseExpiresAt: past });

    const repoA = new AiEnrichmentRepository(client.db);
    const repoB = new AiEnrichmentRepository(clientB.db);
    const [c1, c2] = await Promise.all([
      repoA.claimForEnrichment({
        auditId: seeded.auditId,
        provider: "mock-a",
        model: "m",
        leaseMs: 60_000,
      }),
      repoB.claimForEnrichment({
        auditId: seeded.auditId,
        provider: "mock-b",
        model: "m",
        leaseMs: 60_000,
      }),
    ]);
    expect([c1.claimed, c2.claimed].filter(Boolean)).toHaveLength(1);
    const winner = c1.claimed ? c1 : c2;
    expect(winner.reason).toBe("reclaimed_stale");
    expect(winner.record.attemptCount).toBeGreaterThanOrEqual(2);
  });

  it("crash simulation: expired lease recovers; completed cannot be stolen", async () => {
    const seeded = await seedCompletedAuditWithReport("crash");
    const ai = new AiEnrichmentRepository(client.db);
    // Simulate crash: pending with expired lease left behind
    const past = new Date(Date.now() - 90_000);
    await ai.create({
      auditId: seeded.auditId,
      provider: "crashed-worker",
      model: "mock",
      status: "pending",
      claimLeaseMs: 1,
    });
    await ai.setLeaseForTests(seeded.auditId, { claimedAt: past, leaseExpiresAt: past });

    const provider = createMockProvider();
    const { svc } = service(clientB, provider, { disableProcessLocalCoalesce: true });
    const recovered = await svc.enrich({ auditId: seeded.auditId });
    expect(recovered.claimed).toBe(true);
    expect(recovered.record.status).toBe("completed");
    expect(recovered.record.attemptCount).toBeGreaterThanOrEqual(2);
    expect(provider.callCount).toBe(1);

    // Completed cannot be reclaimed
    const steal = await new AiEnrichmentRepository(client.db).claimForEnrichment({
      auditId: seeded.auditId,
      provider: "thief",
      model: "m",
      forceRetry: true,
      leaseMs: 60_000,
    });
    expect(steal.claimed).toBe(false);
    expect(steal.reason).toBe("already_completed");
  });

  it("persists actual provider model and token usage from completion", async () => {
    const seeded = await seedCompletedAuditWithReport("meta");
    const provider = createMockProvider({ model: "actual-mock-model-xyz" });
    const original = provider.complete.bind(provider);
    provider.complete = async (req) => {
      const r = await original(req);
      return {
        ...r,
        model: "actual-mock-model-xyz",
        provider: "mock",
        usage: { inputTokens: 42, outputTokens: 17 },
      };
    };
    const { svc } = service(client, provider);
    const result = await svc.enrich({ auditId: seeded.auditId });
    expect(result.record.status).toBe("completed");
    expect(result.record.model).toBe("actual-mock-model-xyz");
    expect(result.record.provider).toBe("mock");
    expect(result.record.inputTokens).toBe(42);
    expect(result.record.outputTokens).toBe(17);
    expect(result.record.estimatedCostUsd).toBeNull();
  });

  it("total deadline prevents full second timeout after first burns budget", async () => {
    const seeded = await seedCompletedAuditWithReport("deadline");
    let call = 0;
    const timeouts: number[] = [];
    const provider = createMockProvider({
      behavior: { kind: "rate_limit_then_success", failTimes: 1 },
    });
    const original = provider.complete.bind(provider);
    provider.complete = async (req) => {
      call += 1;
      timeouts.push(req.timeoutMs);
      return original(req);
    };

    // Fake clock: start 0; after first call advance past most of budget before retry sleep
    let nowMs = 1_000_000;
    const { svc } = service(client, provider, {
      config: enabledConfig({
        timeoutMs: 5_000,
        totalDeadlineMs: 1_000,
        maxRetries: 1,
      }),
    });
    // Inject clock via constructing service directly
    const timed = new AiEnrichmentService({
      db: client.db,
      hashSecret: HASH_SECRET,
      provider,
      config: enabledConfig({
        timeoutMs: 5_000,
        totalDeadlineMs: 800,
        maxRetries: 1,
      }),
      retryDelayMs: 50,
      now: () => {
        // First provider call sees remaining ~800; after first failure burn remaining.
        if (call >= 1) nowMs = 1_000_000 + 750;
        return new Date(nowMs);
      },
      sleep: async () => {
        nowMs += 100;
      },
    });
    void svc;
    const result = await timed.enrich({ auditId: seeded.auditId });
    // Either completes with second attempt using reduced timeout, or fails AI_TIMEOUT —
    // second attempt must never receive full 5000ms budget.
    if (timeouts.length >= 2) {
      expect(timeouts[1]!).toBeLessThan(timeouts[0]!);
      expect(timeouts[1]!).toBeLessThan(5_000);
    } else {
      expect(result.record.errorCode).toBe(AiErrorCode.AI_TIMEOUT);
    }
    const reports = new ReportRepository(client.db, HASH_SECRET);
    const reportAfter = await reports.findByAuditId(seeded.auditId);
    expect(JSON.stringify(reportAfter?.reportJson)).toBe(seeded.reportJsonBefore);
  });
});
