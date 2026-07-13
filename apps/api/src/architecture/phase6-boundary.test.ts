import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const apiRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const monorepoRoot = join(apiRoot, "../../..");

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walkTsFiles(full, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

describe("Phase 6 architecture boundaries", () => {
  const srcFiles = walkTsFiles(apiRoot).filter(
    (f) =>
      !f.includes(`${join("architecture")}`) &&
      !f.endsWith(".test.ts") &&
      // Compile-only Phase 1 spike — not imported by production routes
      !f.endsWith("x402-spike.compile.ts"),
  );

  it("production routes do not import official @okxweb3 packages directly (adapter isolation)", () => {
    for (const file of srcFiles) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/@okxweb3\/x402/);
    }
    // Spike file exists but must not be imported by server/app
    const server = readFileSync(join(apiRoot, "server.ts"), "utf8");
    const app = readFileSync(join(apiRoot, "app.ts"), "utf8");
    expect(server).not.toMatch(/x402-spike/);
    expect(app).not.toMatch(/x402-spike/);
    expect(app).not.toMatch(/@okxweb3\/x402/);
    // Production wiring goes through @agentlint/payments createFacilitatorAdapter
    expect(app).toMatch(/createFacilitatorAdapter/);
  });

  it("paid ASP route exists and has no manual settlement/debug endpoints", () => {
    const asp = readFileSync(join(apiRoot, "routes/asp.ts"), "utf8");
    expect(asp).toMatch(/PaymentApplicationService/);
    expect(asp).not.toMatch(/markPaid|forceSettle|debugPayment/i);
    const app = readFileSync(join(apiRoot, "app.ts"), "utf8");
    expect(app).toMatch(/\/asp\/v1/);
  });

  it("api does not import fixture/testing modules from audit-engine", () => {
    for (const file of srcFiles) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/create-orchestrator-for-tests/);
      expect(text).not.toMatch(/run-fixture-audit/);
      expect(text).not.toMatch(/createAuditOrchestratorForTests/);
      expect(text).not.toMatch(/@agentlint\/audit-engine\/testing/);
      expect(text).not.toMatch(/fixtures\/run-fixture/);
    }
  });

  it("api does not import SafeHttpClient internals", () => {
    for (const file of srcFiles) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/safe-http\/safe-http-client/);
      expect(text).not.toMatch(/createSafeHttpClient/);
    }
  });

  it("public audit routes use application service only", () => {
    const auditsRoute = readFileSync(join(apiRoot, "routes/audits.ts"), "utf8");
    const reportsRoute = readFileSync(join(apiRoot, "routes/reports.ts"), "utf8");
    expect(auditsRoute).toMatch(/PublicAuditApplicationService/);
    expect(reportsRoute).toMatch(/PublicAuditApplicationService/);
    expect(auditsRoute).not.toMatch(/AuditOrchestrator/);
    expect(reportsRoute).not.toMatch(/AuditOrchestrator/);
  });

  it("web does not import database or audit-engine packages", () => {
    const webRoot = join(monorepoRoot, "apps/web");
    const webFiles = walkTsFiles(webRoot).filter((f) => !f.includes("node_modules"));
    for (const file of webFiles) {
      const text = readFileSync(file, "utf8");
      const rel = relative(monorepoRoot, file);
      expect(text, rel).not.toMatch(/@agentlint\/database/);
      expect(text, rel).not.toMatch(/@agentlint\/audit-engine/);
      expect(text, rel).not.toMatch(/from ["']pg["']/);
    }
  });

  it("report read model file does not update report_json", () => {
    const readModel = readFileSync(join(apiRoot, "services/public-report-read-model.ts"), "utf8");
    expect(readModel).not.toMatch(/\.update\(/);
    expect(readModel).not.toMatch(/reportJson\s*=/);
    expect(readModel).not.toMatch(/finalizeReport/);
  });

  it("no public AI mutation route", () => {
    const app = readFileSync(join(apiRoot, "app.ts"), "utf8");
    expect(app).not.toMatch(/\/ai\/enrich/);
    expect(app).not.toMatch(/enrichment.*post/i);
  });

  it("queue payload schema rejects URL/request body/query fields", () => {
    const payload = readFileSync(join(apiRoot, "services/audit-job-payload.ts"), "utf8");
    expect(payload).toMatch(/audit-job-v2/);
    expect(payload).toMatch(/FORBIDDEN_AUDIT_JOB_FIELDS/);
    expect(payload).toMatch(/requestUrl/);
    expect(payload).toMatch(/serviceDescription/);
    // Production schema object must only list safe keys
    expect(payload).toMatch(/schemaVersion:\s*z\.literal\("audit-job-v2"\)/);
    expect(payload).toMatch(/auditId:\s*z\.string\(\)\.uuid\(\)/);
    expect(payload).not.toMatch(/requestUrl:\s*z\./);
    expect(payload).not.toMatch(/displayUrl:\s*z\./);
    expect(payload).not.toMatch(/targetUrl:\s*z\./);
  });

  it("worker loads target from DB and does not accept fixture executor injection", () => {
    const queue = readFileSync(join(apiRoot, "services/audit-job-queue.ts"), "utf8");
    expect(queue).toMatch(/AuditOrchestrator\.create/);
    expect(queue).toMatch(/target\.normalizedUrl/);
    expect(queue).not.toMatch(/createAuditOrchestratorForTests/);
    expect(queue).not.toMatch(/sampleExecutor/);
    expect(queue).not.toMatch(/fixtureName/);
    expect(queue).toMatch(/claimToken|leaseExpiresAt|AUDIT_JOB_PROCESSING/);
  });

  it("audit create rate limiter is fail-closed", () => {
    const app = readFileSync(join(apiRoot, "app.ts"), "utf8");
    expect(app).toMatch(/createRateLimiter/);
    expect(app).toMatch(/fail-closed|false\)/);
    const service = readFileSync(join(apiRoot, "services/public-audit-application.ts"), "utf8");
    expect(service).toMatch(/createRateLimiter/);
    expect(service).toMatch(/RATE_LIMIT_UNAVAILABLE|QUEUE_UNAVAILABLE/);
    expect(service).toMatch(/PUBLIC_URL_QUERY_NOT_ALLOWED|assertPublicAuditUrlPolicy/);
  });
});
