/**
 * Integration: persist completed deterministic audit using fixture samples.
 * Requires DATABASE_URL and running Postgres.
 */
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  createDatabaseClient,
  assertSafeTestDatabaseUrl,
  hashIdempotencyKey,
} from "@agentlint/database";
import { AuditOrchestrator } from "./audit-orchestrator.js";

const databaseUrl = process.env.DATABASE_URL;
const hashSecret =
  process.env.PERSISTENCE_HASH_SECRET ?? "dev-only-persistence-hash-secret-32chars!!";

const describeIfDb = databaseUrl ? describe : describe.skip;

describeIfDb("AuditOrchestrator integration (fixtures + postgres)", () => {
  let client: ReturnType<typeof createDatabaseClient>;

  beforeAll(() => {
    assertSafeTestDatabaseUrl(databaseUrl!);
    client = createDatabaseClient(databaseUrl!);
  });

  afterAll(async () => {
    await client.close();
  });

  it("completes healthy fixture with score, findings persistence, and report", async () => {
    const orch = new AuditOrchestrator({ db: client, hashSecret });
    const key = `phase4-healthy-${Date.now()}`;
    const result = await orch.run({
      targetUrl: "https://fixture.example.com/api/health",
      source: "internal",
      mode: "passive_public",
      fixtureName: "healthy_json",
      idempotencyKey: key,
    });
    expect(result.status).toBe("completed");
    expect(result.overallScore).not.toBeNull();
    expect(result.grade).not.toBeNull();
    expect(result.scoreVersion).toBe("score-v1");
    expect(result.engineVersion).toMatch(/audit-engine/);
    expect(result.runs.length).toBeGreaterThan(0);

    // idempotency returns same audit
    const again = await orch.run({
      targetUrl: "https://fixture.example.com/api/health",
      source: "internal",
      mode: "passive_public",
      fixtureName: "healthy_json",
      idempotencyKey: key,
    });
    expect(again.auditId).toBe(result.auditId);
    expect(hashIdempotencyKey(hashSecret, key)).toHaveLength(64);
  });

  it("secret fixture does not embed raw secrets in findings evidence", async () => {
    const orch = new AuditOrchestrator({ db: client, hashSecret });
    const result = await orch.run({
      targetUrl: "https://fixture.example.com/api/secret",
      source: "internal",
      mode: "passive_public",
      fixtureName: "secret_leak",
      idempotencyKey: `phase4-secret-${Date.now()}`,
    });
    expect(result.status).toBe("completed");
    expect(result.overallScore).toBeLessThanOrEqual(39);
    const blob = JSON.stringify(result.findings);
    expect(blob).not.toMatch(/sk-[a-z0-9]{10,}/i);
    expect(result.findings.some((f) => f.checkId.includes("secret"))).toBe(true);
  });

  it("re-audit creates a new audit id for a new idempotency key", async () => {
    const orch = new AuditOrchestrator({ db: client, hashSecret });
    const a = await orch.run({
      targetUrl: "https://fixture.example.com/api/health",
      source: "internal",
      mode: "passive_public",
      fixtureName: "healthy_json",
      idempotencyKey: `phase4-reaudit-a-${Date.now()}`,
    });
    const b = await orch.run({
      targetUrl: "https://fixture.example.com/api/health",
      source: "internal",
      mode: "passive_public",
      fixtureName: "healthy_json",
      idempotencyKey: `phase4-reaudit-b-${Date.now()}`,
    });
    expect(a.auditId).not.toBe(b.auditId);
    expect(a.overallScore).toBe(b.overallScore);
  });
});
