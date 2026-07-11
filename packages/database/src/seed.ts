import { loadRootEnvFile } from "@agentlint/config";
import { reportJsonSnapshotSchema } from "@agentlint/shared";
import { createDatabaseClient } from "./client.js";
import { AuditTargetRepository } from "./repositories/audit-target-repository.js";
import { AuditRepository } from "./repositories/audit-repository.js";
import { AuditRunRepository } from "./repositories/audit-run-repository.js";
import { FindingRepository } from "./repositories/finding-repository.js";
import { AiEnrichmentRepository } from "./repositories/ai-enrichment-repository.js";
import { UsageEventRepository } from "./repositories/usage-event-repository.js";
import { ReportRepository } from "./repositories/report-repository.js";
import { assertSafeHashSecret, hashRequestFingerprint, hashTarget } from "./utils/hashing.js";
import { eq } from "drizzle-orm";
import { usageEvents } from "./schema/usage-events.js";

const SEED_MARKER_EVENT = "seed.fixture_loaded";
const SEED_TARGET_URL = "https://example.com/api/agent";
const SEED_HOSTNAME = "example.com";

/**
 * Development sample seed — safe reserved domain only.
 * Marked as fixtureKind: development_sample. Not a real audit result.
 * Idempotent via usage event marker + target hash lookup.
 */
async function main(): Promise<void> {
  loadRootEnvFile();

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required for seed");
  }

  if (!process.env.PERSISTENCE_HASH_SECRET?.trim()) {
    throw new Error(
      "PERSISTENCE_HASH_SECRET is required for seed. Set an explicit value in repository-root .env (see .env.example).",
    );
  }
  const hashSecret = assertSafeHashSecret({
    secret: process.env.PERSISTENCE_HASH_SECRET,
    nodeEnv: process.env.NODE_ENV ?? "development",
  });

  const client = createDatabaseClient({
    connectionString: databaseUrl,
    max: 3,
  });

  try {
    const existingMarkers = await client.db
      .select()
      .from(usageEvents)
      .where(eq(usageEvents.eventName, SEED_MARKER_EVENT))
      .limit(1);

    if (existingMarkers.length > 0) {
      console.log("Seed already applied (marker found). Skipping duplicate inserts.");
      return;
    }

    await client.transaction(async (tx) => {
      const targets = new AuditTargetRepository(tx);
      const audits = new AuditRepository(tx, hashSecret);
      const runs = new AuditRunRepository(tx);
      const findings = new FindingRepository(tx);
      const ai = new AiEnrichmentRepository(tx);
      const usage = new UsageEventRepository(tx);

      const targetHash = hashTarget(SEED_TARGET_URL);
      const { target } = await targets.createOrGet({
        normalizedUrl: SEED_TARGET_URL,
        hostname: SEED_HOSTNAME,
        targetHash,
      });

      const fingerprint = hashRequestFingerprint(
        JSON.stringify({
          targetUrl: SEED_TARGET_URL,
          method: "GET",
          source: "internal",
          fixture: "development_sample",
        }),
      );

      const audit = await audits.create({
        targetId: target.id,
        source: "internal",
        auditMode: "passive_public",
        requestFingerprint: fingerprint,
        inputSnapshot: {
          targetUrl: SEED_TARGET_URL,
          serviceName: "Example Agent API",
          serviceDescription: "Development sample service description for AgentLint fixtures.",
          requestMethod: "GET",
          auditMode: "passive_public",
          source: "internal",
          fixtureKind: "development_sample",
        },
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v0-shell",
        limitations: [
          "This is a development sample fixture, not a live audit of a real production service.",
          "Deterministic scanner and network checks are not executed by the seed script.",
        ],
      });

      await audits.markRunning(audit.id);
      await audits.markCompleted(audit.id, {
        overallScore: 78,
        grade: "C",
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v0-shell",
        scoreBreakdown: {
          reliability: 20,
          apiCorrectness: 16,
          securityHygiene: 18,
          agentUsability: 12,
          marketplaceReadiness: 12,
          capsApplied: [],
          scoreVersion: "score-v1",
        },
        limitations: [
          "This is a development sample fixture, not a live audit of a real production service.",
        ],
      });

      await runs.insertMany([
        {
          auditId: audit.id,
          sampleIndex: 0,
          statusCode: 200,
          contentType: "application/json",
          responseBytes: 256,
          dnsMs: 12,
          ttfbMs: 40,
          totalMs: 55,
          responseShape: {
            rootType: "object",
            topLevelKeys: ["status", "data"],
            isJson: true,
            approximateDepth: 2,
          },
          redirectChain: [],
        },
        {
          auditId: audit.id,
          sampleIndex: 1,
          statusCode: 200,
          contentType: "application/json",
          responseBytes: 260,
          dnsMs: 10,
          ttfbMs: 38,
          totalMs: 50,
          responseShape: {
            rootType: "object",
            topLevelKeys: ["status", "data"],
            isJson: true,
            approximateDepth: 2,
          },
          redirectChain: [],
        },
        {
          auditId: audit.id,
          sampleIndex: 2,
          statusCode: 200,
          contentType: "application/json",
          responseBytes: 258,
          dnsMs: 11,
          ttfbMs: 42,
          totalMs: 58,
          responseShape: {
            rootType: "object",
            topLevelKeys: ["status", "data"],
            isJson: true,
            approximateDepth: 2,
          },
          redirectChain: [],
        },
      ]);

      await findings.insertMany([
        {
          auditId: audit.id,
          findingKey: "http.latency.acceptable:median",
          checkId: "http.latency.acceptable",
          severity: "low",
          category: "reliability",
          title: "Median latency is acceptable (sample)",
          summary: "Sample fixture records bounded latency metadata only.",
          evidence: [{ label: "median_total_ms", value: "55", redacted: false }],
          remediation: "Monitor p95 latency under production load.",
          penalty: 0,
          confidence: "high",
          source: "deterministic",
          references: [],
        },
        {
          auditId: audit.id,
          findingKey: "listing.description.clear:partial",
          checkId: "listing.description.clear",
          severity: "medium",
          category: "marketplace_readiness",
          title: "Service description could be more specific (sample)",
          summary: "Development fixture demonstrates a medium marketplace finding.",
          evidence: [{ label: "description_length", value: "64", redacted: false }],
          remediation: "Describe inputs, outputs, and value proposition explicitly.",
          penalty: 5,
          confidence: "medium",
          source: "deterministic",
          references: [],
        },
        {
          auditId: audit.id,
          findingKey: "security.headers:missing-some",
          checkId: "security.headers",
          severity: "low",
          category: "security_hygiene",
          title: "Some recommended security headers absent (sample)",
          summary: "Sample fixture only — no live header inspection performed by seed.",
          evidence: [{ label: "note", value: "fixture-only", redacted: false }],
          remediation: "Add standard security headers on production endpoints.",
          penalty: 2,
          confidence: "low",
          source: "deterministic",
          references: [],
        },
      ]);

      await ai.create({
        auditId: audit.id,
        provider: "deepseek",
        model: "deepseek-v4-flash",
        status: "skipped",
        errorCode: "SEED_SKIPPED",
      });

      const completed = await audits.findById(audit.id);
      if (!completed) {
        throw new Error("Seed audit missing after completion");
      }

      const snapshot = reportJsonSnapshotSchema.parse({
        schemaVersion: "report-v1",
        auditId: audit.id,
        generatedAt: new Date().toISOString(),
        scoreVersion: "score-v1",
        engineVersion: "audit-engine-v0-shell",
        status: "completed",
        overallScore: 78,
        grade: "C",
        scoreBreakdown: {
          reliability: 20,
          apiCorrectness: 16,
          securityHygiene: 18,
          agentUsability: 12,
          marketplaceReadiness: 12,
          capsApplied: [],
          scoreVersion: "score-v1",
        },
        target: {
          hostname: SEED_HOSTNAME,
          displayUrl: SEED_TARGET_URL,
        },
        input: {
          targetUrl: SEED_TARGET_URL,
          serviceName: "Example Agent API",
          serviceDescription: "Development sample service description for AgentLint fixtures.",
          requestMethod: "GET",
          auditMode: "passive_public",
          source: "internal",
          fixtureKind: "development_sample",
        },
        findings: [
          {
            findingKey: "http.latency.acceptable:median",
            checkId: "http.latency.acceptable",
            severity: "low",
            category: "reliability",
            title: "Median latency is acceptable (sample)",
            summary: "Sample fixture records bounded latency metadata only.",
            evidence: [{ label: "median_total_ms", value: "55", redacted: false }],
            remediation: "Monitor p95 latency under production load.",
            penalty: 0,
            confidence: "high",
            source: "deterministic",
            references: [],
          },
          {
            findingKey: "listing.description.clear:partial",
            checkId: "listing.description.clear",
            severity: "medium",
            category: "marketplace_readiness",
            title: "Service description could be more specific (sample)",
            summary: "Development fixture demonstrates a medium marketplace finding.",
            evidence: [{ label: "description_length", value: "64", redacted: false }],
            remediation: "Describe inputs, outputs, and value proposition explicitly.",
            penalty: 5,
            confidence: "medium",
            source: "deterministic",
            references: [],
          },
          {
            findingKey: "security.headers:missing-some",
            checkId: "security.headers",
            severity: "low",
            category: "security_hygiene",
            title: "Some recommended security headers absent (sample)",
            summary: "Sample fixture only — no live header inspection performed by seed.",
            evidence: [{ label: "note", value: "fixture-only", redacted: false }],
            remediation: "Add standard security headers on production endpoints.",
            penalty: 2,
            confidence: "low",
            source: "deterministic",
            references: [],
          },
        ],
        limitations: [
          "This is a development sample fixture, not a live audit of a real production service.",
        ],
        metrics: {
          sampleCount: 3,
          medianTotalMs: 55,
          p95TotalMs: 58,
        },
        aiEnrichment: {
          status: "skipped",
          summary: null,
        },
        visibility: "unlisted",
        fixtureKind: "development_sample",
      });

      const reports = new ReportRepository(tx, hashSecret);
      await reports.finalize({
        auditId: audit.id,
        reportSnapshot: snapshot,
        visibility: "unlisted",
        publish: false,
      });

      await usage.append({
        auditId: audit.id,
        eventName: "audit.completed",
        properties: { source: "seed", fixture: true },
      });

      await usage.append({
        auditId: audit.id,
        eventName: SEED_MARKER_EVENT,
        properties: { domain: SEED_HOSTNAME, fixture: true },
      });
    });

    console.log("Seed completed successfully (development sample fixture).");
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("Seed failed:", message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted]"));
  process.exit(1);
});
