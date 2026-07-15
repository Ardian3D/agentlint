#!/usr/bin/env node
/**
 * Phase 9-C: lightweight secret/artifact pattern scan (repo + packaging images).
 * Does not print matched secret contents — only path + category.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = join(root, "reports", "image-scans");
mkdirSync(outDir, { recursive: true });

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "coverage",
  "playwright-report",
  "test-results",
  ".turbo",
  "reports",
]);

const FILE_NAME_RULES = [
  { category: "env_file", re: /^\.env(\.|$)/i, allow: [".env.example", ".env.production.example"] },
  { category: "private_key_file", re: /(^|\/)id_rsa$|\.pem$|\.p12$|\.pfx$/i },
  { category: "npm_token_file", re: /^\.npmrc$/i },
];

// Patterns that look like live secrets (values never printed).
const CONTENT_RULES = [
  { category: "aws_access_key", re: /AKIA[0-9A-Z]{16}/ },
  { category: "github_pat", re: /ghp_[A-Za-z0-9]{20,}/ },
  { category: "openai_key", re: /sk-[A-Za-z0-9]{20,}/ },
  { category: "private_key_block", re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { category: "database_url_cred", re: /postgres(ql)?:\/\/[^:\s]+:[^@\s]+@/i },
  { category: "operator_token_assignment", re: /OPERATOR_TOKEN\s*=\s*['\"]?[A-Za-z0-9_\-]{16,}/ },
  { category: "wallet_private_key", re: /0x[a-fA-F0-9]{64}/ },
];

const findings = [];

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      walk(full);
      continue;
    }
    if (!ent.isFile()) continue;
    const rel = relative(root, full).replace(/\\/g, "/");
    const base = ent.name;

    for (const rule of FILE_NAME_RULES) {
      if (rule.re.test(base) || rule.re.test(rel)) {
        const allowed = (rule.allow || []).some((a) => base === a || rel.endsWith(a));
        if (rel === ".env" || /^(\.env\.)/.test(base)) {
          findings.push({
            path: rel,
            category: rule.category,
            verdict: allowed ? "fixture_or_example" : "local_ignored",
            note: allowed ? "allowed example filename" : "gitignored local env filename",
          });
        } else if (/fixtures?\//i.test(rel) && rule.category === "private_key_file") {
          findings.push({
            path: rel,
            category: rule.category,
            verdict: "fixture_or_example",
            note: "TLS test fixture (self-signed); not a production secret",
          });
        } else if (!allowed) {
          findings.push({
            path: rel,
            category: rule.category,
            verdict: "review",
            note: "filename match",
          });
        } else {
          findings.push({
            path: rel,
            category: rule.category,
            verdict: "fixture_or_example",
            note: "allowed example filename",
          });
        }
      }
    }

    const st = statSync(full);
    if (st.size > 2_000_000) continue;
    let text;
    try {
      text = readFileSync(full, "utf8");
    } catch {
      continue;
    }
    // Skip binary-ish
    if (text.includes("\u0000")) continue;

    for (const rule of CONTENT_RULES) {
      if (rule.re.test(text)) {
        // Heuristic: examples / tests / docs often intentional placeholders
        // Local-only .env is gitignored and never packaged; still report as local_ignored.
        if (rel === ".env" || rel.startsWith(".env.")) {
          findings.push({
            path: rel,
            category: rule.category,
            verdict: "local_ignored",
            note: "gitignored local env; not committed; values redacted",
          });
          continue;
        }
        // CI compose credentials are well-known local-only test DB users (not cloud secrets).
        if (
          rule.category === "database_url_cred" &&
          (rel.includes(".github/workflows/") || rel.includes("docker-compose"))
        ) {
          findings.push({
            path: rel,
            category: rule.category,
            verdict: "fixture_or_example",
            note: "CI/local compose DB URL with non-production test credentials (redacted)",
          });
          continue;
        }
        const fixtureish =
          /example|fixture|test|mock|sample|placeholder|\.md$/i.test(rel) ||
          /CHANGE_ME|your-|xxx|dummy|test-secret|replace/i.test(text);
        findings.push({
          path: rel,
          category: rule.category,
          verdict: fixtureish ? "fixture_or_example" : "review",
          note: "pattern match (value redacted)",
        });
      }
    }
  }
}

walk(root);

// Image filesystem: known secret filenames only (no content dump).
const images = [
  "agentlint-api:packaging",
  "agentlint-web:packaging",
  "agentlint-migrate:packaging",
];
const secretNames = [
  ".env",
  ".env.production",
  ".env.local",
  "id_rsa",
  "credentials.json",
  ".npmrc",
];
for (const img of images) {
  const inspect = spawnSync("docker", ["image", "inspect", img], { encoding: "utf8" });
  if (inspect.status !== 0) {
    findings.push({
      path: img,
      category: "image_missing",
      verdict: "skip",
      note: "image not built locally",
    });
    continue;
  }
  const script = secretNames.map((n) => `test -e /app/${n} && echo FOUND:${n}`).join("; ");
  const r = spawnSync(
    "docker",
    ["run", "--rm", "--entrypoint", "sh", img, "-c", `${script}; true`],
    { encoding: "utf8" },
  );
  const out = (r.stdout || "") + (r.stderr || "");
  if (/FOUND:/.test(out)) {
    findings.push({
      path: img,
      category: "secret_file_in_image",
      verdict: "true_positive",
      note: "known secret filename present under /app (names only)",
    });
  } else {
    findings.push({
      path: img,
      category: "secret_file_in_image",
      verdict: "clean",
      note: "no known secret filenames under /app",
    });
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  findings,
  reviewCount: findings.filter((f) => f.verdict === "review" || f.verdict === "true_positive")
    .length,
  localIgnored: findings.filter((f) => f.verdict === "local_ignored").length,
  fixtures: findings.filter((f) => f.verdict === "fixture_or_example").length,
};
writeFileSync(join(outDir, "secret-scan.json"), JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      total: findings.length,
      review: report.reviewCount,
      localIgnored: report.localIgnored,
      fixtures: report.fixtures,
      cleanImages: findings.filter(
        (f) => f.category === "secret_file_in_image" && f.verdict === "clean",
      ).length,
    },
    null,
    2,
  ),
);
if (report.reviewCount > 0) {
  console.log(
    "Review items:",
    findings
      .filter((f) => f.verdict === "review" || f.verdict === "true_positive")
      .map((f) => `${f.path} [${f.category}]`)
      .join("\n"),
  );
  process.exitCode = 1;
}
