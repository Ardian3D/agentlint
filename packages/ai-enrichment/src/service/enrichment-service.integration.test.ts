/**
 * Integration tests: AI enrichment persistence against PostgreSQL.
 * Uses mock provider only — no internet, no real DeepSeek key.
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
  // packages/ai-enrichment/src/service → packages/database/migrations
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
  let testUrl: string;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    // Dedicated DB so parallel package tests do not TRUNCATE each other (deadlocks / missing rows).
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
  }, 120_000);

  afterAll(async () => {
    await client?.close();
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

  it("enriches a completed deterministic audit and persists validated output", async () => {
    const seeded = await seedCompletedAuditWithReport("ok");
    const provider = createMockProvider();
    const service = new AiEnrichmentService({
      db: client.db,
      provider,
      config: enabledConfig(),
      retryDelayMs: 0,
    });

    const result = await service.enrich({
      auditId: seeded.auditId,
      report: seeded.report,
    });

    expect(result.record.status).toBe("completed");
    expect(result.providerCalled).toBe(true);
    expect(result.reusedExisting).toBe(false);
    expect(result.record.validatedOutput?.schemaVersion).toBe("ai-enrichment-v1");
    expect(result.record.validatedOutput?.topPriorities[0]?.findingKey).toBe(
      "response.json.valid.v1:sample_0",
    );
    expect(result.record.errorCode).toBeNull();
    expect(provider.callCount).toBe(1);

    // Never store raw prompt / raw provider envelope fields on the row
    const row = await client.db.execute(sql`
      SELECT validated_output, error_code, provider, model
      FROM ai_enrichments WHERE audit_id = ${seeded.auditId}
    `);
    const stored = row.rows[0] as {
      validated_output: unknown;
      error_code: string | null;
      provider: string;
      model: string;
    };
    const asJson = JSON.stringify(stored);
    expect(asJson).not.toMatch(/<<<UNTRUSTED_AUDIT_DATA>>>/);
    expect(asJson).not.toMatch(/"choices"/);
    expect(asJson).not.toMatch(/sk-/);
  });

  it("leaves deterministic score, grade, findings, and immutable report unchanged", async () => {
    const seeded = await seedCompletedAuditWithReport("immut");
    const audits = new AuditRepository(client.db, HASH_SECRET);
    const reports = new ReportRepository(client.db, HASH_SECRET);
    const service = new AiEnrichmentService({
      db: client.db,
      provider: createMockProvider(),
      config: enabledConfig(),
      retryDelayMs: 0,
    });

    await service.enrich({ auditId: seeded.auditId, report: seeded.report });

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
    const service = new AiEnrichmentService({
      db: client.db,
      provider,
      config: enabledConfig(),
      retryDelayMs: 0,
    });

    const result = await service.enrich({ auditId: seeded.auditId, report: seeded.report });
    expect(result.record.status).toBe("failed");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_MALFORMED_JSON);
    expect(result.record.validatedOutput).toBeNull();

    const reportAfter = await reports.findByAuditId(seeded.auditId);
    expect(JSON.stringify(reportAfter?.reportJson)).toBe(seeded.reportJsonBefore);
  });

  it("fails on hallucinated findingKey", async () => {
    const seeded = await seedCompletedAuditWithReport("hall");
    const service = new AiEnrichmentService({
      db: client.db,
      provider: createMockProvider({ behavior: { kind: "hallucinated_key" } }),
      config: enabledConfig(),
      retryDelayMs: 0,
    });
    const result = await service.enrich({ auditId: seeded.auditId, report: seeded.report });
    expect(result.record.status).toBe("failed");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_UNKNOWN_FINDING_KEY);
  });

  it("fails on provider timeout", async () => {
    const seeded = await seedCompletedAuditWithReport("to");
    const service = new AiEnrichmentService({
      db: client.db,
      provider: createMockProvider({ behavior: { kind: "timeout" } }),
      config: enabledConfig({ maxRetries: 0 }),
      retryDelayMs: 0,
    });
    const result = await service.enrich({ auditId: seeded.auditId, report: seeded.report });
    expect(result.record.status).toBe("failed");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_TIMEOUT);
  });

  it("retries once on 429 then completes", async () => {
    const seeded = await seedCompletedAuditWithReport("429");
    const provider = createMockProvider({
      behavior: { kind: "rate_limit_then_success", failTimes: 1 },
    });
    const service = new AiEnrichmentService({
      db: client.db,
      provider,
      config: enabledConfig({ maxRetries: 1 }),
      retryDelayMs: 0,
    });
    const result = await service.enrich({ auditId: seeded.auditId, report: seeded.report });
    expect(result.record.status).toBe("completed");
    expect(provider.callCount).toBe(2);
  });

  it("concurrency: concurrent enrich calls invoke provider once", async () => {
    const seeded = await seedCompletedAuditWithReport("race");
    const provider = createMockProvider();
    const service = new AiEnrichmentService({
      db: client.db,
      provider,
      config: enabledConfig(),
      retryDelayMs: 0,
    });

    const [a, b] = await Promise.all([
      service.enrich({ auditId: seeded.auditId, report: seeded.report }),
      service.enrich({ auditId: seeded.auditId, report: seeded.report }),
    ]);

    expect(provider.callCount).toBe(1);
    expect(a.record.status).toBe("completed");
    expect(b.record.status).toBe("completed");
    expect(a.record.id).toBe(b.record.id);

    const count = await client.db.execute(sql`
      SELECT count(*)::int AS c FROM ai_enrichments WHERE audit_id = ${seeded.auditId}
    `);
    expect(Number((count.rows[0] as { c: number }).c)).toBe(1);
  });

  it("returns existing completed enrichment without re-calling provider", async () => {
    const seeded = await seedCompletedAuditWithReport("reuse");
    const provider = createMockProvider();
    const service = new AiEnrichmentService({
      db: client.db,
      provider,
      config: enabledConfig(),
      retryDelayMs: 0,
    });

    const first = await service.enrich({ auditId: seeded.auditId, report: seeded.report });
    const second = await service.enrich({ auditId: seeded.auditId, report: seeded.report });

    expect(first.record.status).toBe("completed");
    expect(second.reusedExisting).toBe(true);
    expect(second.providerCalled).toBe(false);
    expect(provider.callCount).toBe(1);
    expect(second.record.id).toBe(first.record.id);
  });

  it("AI disabled → skipped, no provider call", async () => {
    const seeded = await seedCompletedAuditWithReport("off");
    const provider = createMockProvider();
    const service = new AiEnrichmentService({
      db: client.db,
      provider,
      config: disabledConfig(),
      retryDelayMs: 0,
    });

    const result = await service.enrich({ auditId: seeded.auditId, report: seeded.report });
    expect(result.record.status).toBe("skipped");
    expect(result.record.errorCode).toBe(AiErrorCode.AI_DISABLED);
    expect(result.providerCalled).toBe(false);
    expect(provider.callCount).toBe(0);
  });

  it("missing API key while enabled and no mock → config failure, no network", async () => {
    const seeded = await seedCompletedAuditWithReport("nokey");
    const service = new AiEnrichmentService({
      db: client.db,
      // no provider inject → would use DeepSeek only if key present
      config: enabledConfig({ apiKey: "" }),
      retryDelayMs: 0,
    });

    const result = await service.enrich({ auditId: seeded.auditId, report: seeded.report });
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
        // Intentionally invalid shape — must not leave partial garbage as completed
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

  it("Phase 4 fixture score targets remain available on report snapshot object", async () => {
    // Regression anchor: integration seed uses 65/D; fixtures stay authoritative offline.
    const seeded = await seedCompletedAuditWithReport("p4");
    expect(seeded.score).toBe(65);
    expect(seeded.grade).toBe("D");
    expect(seeded.report.overallScore).toBe(65);
  });
});
