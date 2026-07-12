import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as publicApi from "../index.js";

const pkgRoot = join(fileURLToPath(new URL("../..", import.meta.url)));
const srcRoot = join(pkgRoot, "src");
const monorepoRoot = join(pkgRoot, "../..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name === "node_modules" || name === "dist") continue;
      walk(p, out);
    } else if (name.endsWith(".ts") && !name.endsWith(".d.ts")) {
      out.push(p);
    }
  }
  return out;
}

function productionSrcFiles(): string[] {
  return walk(srcRoot).filter((f) => {
    if (f.endsWith(".test.ts")) return false;
    const normalized = f.replace(/\\/g, "/");
    return !normalized.includes("/testing/");
  });
}

describe("AI package isolation", () => {
  it("does not export mock provider, fixture runner, or in-memory report path from package root", () => {
    expect(publicApi).not.toHaveProperty("createMockProvider");
    expect(publicApi).not.toHaveProperty("runAllAiFixtures");
    expect(publicApi).not.toHaveProperty("PHASE4_FIXTURE_REPORTS");
    expect(publicApi).not.toHaveProperty("enrichInMemory");
    expect(publicApi).toHaveProperty("AiEnrichmentService");
    expect(publicApi).toHaveProperty("createDeepSeekClient");
    expect(publicApi).toHaveProperty("loadImmutableReportForEnrichment");
  });

  it("does not import SafeHttpClient or audit scoring", () => {
    for (const file of productionSrcFiles()) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/createSafeHttpClient/);
      expect(text).not.toMatch(/from ["']@agentlint\/audit-engine["']/);
      expect(text).not.toMatch(/scoreAudit/);
      expect(text).not.toMatch(/x402/);
      expect(text).not.toMatch(/@okxweb3/);
    }
  });

  it("does not mutate audits/findings/reports tables (read-only report load OK)", () => {
    for (const file of productionSrcFiles()) {
      const text = readFileSync(file, "utf8");
      const rel = relative(srcRoot, file).replace(/\\/g, "/");
      // Writes: only ai_enrichments repository may mutate AI rows.
      expect(text, rel).not.toMatch(/\.update\(audits/);
      expect(text, rel).not.toMatch(/\.insert\(audits/);
      expect(text, rel).not.toMatch(/FindingRepository/);
      expect(text, rel).not.toMatch(/\.finalize\(/);
      expect(text, rel).not.toMatch(/reportPersistence/i);
      // Immutable report column must never be written by AI package.
      expect(text, rel).not.toMatch(/\.update\(reports/);
      expect(text, rel).not.toMatch(/report_json\s*:/);
      // ReportRepository is allowed only for read (findByAuditId) in load-immutable-report.
      if (text.includes("ReportRepository") && !rel.endsWith("load-immutable-report.ts")) {
        throw new Error(
          `ReportRepository only allowed in load-immutable-report.ts (found in ${rel})`,
        );
      }
      if (text.includes("AuditRepository") && !rel.endsWith("load-immutable-report.ts")) {
        throw new Error(
          `AuditRepository only allowed in load-immutable-report.ts (found in ${rel})`,
        );
      }
    }
  });

  it("does not import test transport helpers", () => {
    for (const file of productionSrcFiles()) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/createSafeHttpClientForTests/);
      expect(text).not.toMatch(/pinned-transport/);
    }
  });
});

describe("deterministic engine must not import AI", () => {
  it("audit-engine source has no ai-enrichment imports", () => {
    const engineSrc = join(monorepoRoot, "packages/audit-engine/src");
    const files = walk(engineSrc);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const rel = relative(engineSrc, file);
      expect(text, rel).not.toMatch(/@agentlint\/ai-enrichment/);
      expect(text, rel).not.toMatch(/from ["'].*ai-enrichment/);
      expect(text, rel).not.toMatch(/deepseek-client/);
      expect(text, rel).not.toMatch(/AiEnrichmentService/);
    }
  });

  it("apps/api has no public enrichment route", () => {
    const apiSrc = join(monorepoRoot, "apps/api/src");
    const files = walk(apiSrc);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/ai-enrichment/);
      expect(text).not.toMatch(/\/enrich/);
      expect(text).not.toMatch(/DeepSeek/);
    }
    const routes = readdirSync(join(apiSrc, "routes"));
    expect(routes).toEqual(expect.arrayContaining(["health.ts", "ready.ts"]));
    expect(routes).not.toContain("enrichment.ts");
    expect(routes).not.toContain("audit.ts");
  });
});
