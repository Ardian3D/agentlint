import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  collectTargets,
  isTextFile,
  scanPublicCopy,
  shouldExclude,
  walk,
} from "./check.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");

test("isTextFile recognizes supported extensions", () => {
  assert.equal(isTextFile("a.ts"), true);
  assert.equal(isTextFile("a.tsx"), true);
  assert.equal(isTextFile("a.md"), true);
  assert.equal(isTextFile("a.svg"), true);
  assert.equal(isTextFile("a.json"), true);
  assert.equal(isTextFile("a.png"), false);
});

test("shouldExclude ignores internal and build paths", () => {
  assert.equal(shouldExclude("docs/internal/IMPLEMENTATION_PLAN.md"), true);
  assert.equal(shouldExclude("reports/PHASE_0_REPORT.md"), true);
  assert.equal(shouldExclude("node_modules/foo/bar.js"), true);
  assert.equal(shouldExclude(".next/static/chunk.js"), true);
  assert.equal(shouldExclude("design-references/x.jpg"), true);
  assert.equal(shouldExclude("apps/web/app/page.tsx"), false);
  assert.equal(shouldExclude("README.md"), false);
});

test("scanPublicCopy passes on clean fixture tree", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agentlint-public-copy-"));
  try {
    fs.mkdirSync(path.join(tmp, "docs", "public"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "apps", "web", "app"), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, "README.md"),
      "# AgentLint\n\nAgent readiness platform for builders.\n",
    );
    fs.writeFileSync(
      path.join(tmp, "docs", "public", "PRODUCT_OVERVIEW.md"),
      "AgentLint audits public endpoints before launch.\n",
    );
    fs.writeFileSync(
      path.join(tmp, "apps", "web", "app", "page.tsx"),
      "export default function Page() { return <h1>AgentLint</h1>; }\n",
    );
    // Internal violation must be ignored
    fs.mkdirSync(path.join(tmp, "docs", "internal"), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, "docs", "internal", "notes.md"),
      "This is a hackathon strategy note.\n",
    );

    const result = scanPublicCopy({
      rootDir: tmp,
      dictPath: path.join(__dirname, "forbidden-terms.json"),
    });
    assert.equal(result.ok, true);
    assert.ok(result.targets.length >= 2);
    assert.equal(result.matches.length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("scanPublicCopy fails when public surface contains forbidden term", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agentlint-public-copy-fail-"));
  try {
    fs.writeFileSync(
      path.join(tmp, "README.md"),
      "AgentLint is a competition entry for judges.\n",
    );
    const result = scanPublicCopy({
      rootDir: tmp,
      dictPath: path.join(__dirname, "forbidden-terms.json"),
    });
    assert.equal(result.ok, false);
    assert.ok(result.matches.length >= 1);
    assert.ok(
      result.matches.some(
        (m) =>
          m.term.toLowerCase().includes("competition") ||
          m.term.toLowerCase().includes("judges"),
      ),
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("walk is recursive under public roots", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agentlint-walk-"));
  try {
    const nested = path.join(tmp, "a", "b", "c");
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, "deep.md"), "ok\n");
    const files = walk(path.join(tmp, "a"), tmp, []);
    assert.equal(files.length, 1);
    assert.ok(files[0].endsWith("deep.md"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("repository public surfaces can be collected without throwing", () => {
  const targets = collectTargets(repoRoot);
  assert.ok(Array.isArray(targets));
  assert.ok(targets.some((t) => t.replace(/\\/g, "/").endsWith("README.md")));
});
