#!/usr/bin/env node
/**
 * Generate production dependency SBOMs (CycloneDX JSON) from pnpm-lock.yaml v9.
 *
 * pnpm lockfile v9 structure:
 * - importers: direct deps per workspace
 * - packages: resolution metadata (integrity)
 * - snapshots: resolved dependency graph (used for transitive walk)
 *
 * Image SBOMs: `pnpm supply-chain:scan-images` when Docker + Trivy are available.
 * Output: reports/sbom/{api,web,migrate,workspace}-deps.cdx.json
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = join(root, "reports", "sbom");
mkdirSync(outDir, { recursive: true });

const lines = readFileSync(join(root, "pnpm-lock.yaml"), "utf8").split(/\r?\n/);

const WORKSPACE_MAP = {
  "@agentlint/api": "apps/api",
  "@agentlint/web": "apps/web",
  "@agentlint/database": "packages/database",
  "@agentlint/shared": "packages/shared",
  "@agentlint/config": "packages/config",
  "@agentlint/audit-engine": "packages/audit-engine",
  "@agentlint/ai-enrichment": "packages/ai-enrichment",
  "@agentlint/payments": "packages/payments",
  "@agentlint/ui": "packages/ui",
};

function unquote(s) {
  if (!s) return s;
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseNameVersion(key) {
  let bare = key;
  const paren = bare.indexOf("(");
  if (paren >= 0) bare = bare.slice(0, paren);
  if (bare.startsWith("@")) {
    const at = bare.indexOf("@", 1);
    return { name: bare.slice(0, at), version: bare.slice(at + 1) };
  }
  const at = bare.lastIndexOf("@");
  return { name: bare.slice(0, at), version: bare.slice(at + 1) };
}

/** importer path -> Map(name, versionRef) for production dependencies only */
function parseImporters() {
  const out = new Map();
  let i = 0;
  while (i < lines.length && lines[i] !== "importers:") i += 1;
  i += 1;
  let current = null;
  let inDeps = false;
  for (; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[A-Za-z]/.test(line)) break;
    const imp = line.match(/^  (\S+):$/);
    if (imp) {
      current = imp[1];
      out.set(current, new Map());
      inDeps = false;
      continue;
    }
    if (!current) continue;
    if (line === "    dependencies:") {
      inDeps = true;
      continue;
    }
    if (/^    [a-zA-Z'@]/.test(line) && line.endsWith(":") && !line.startsWith("      ")) {
      inDeps = false;
      continue;
    }
    if (!inDeps) continue;
    const pkgLine = line.match(/^      (.+):$/);
    if (!pkgLine) continue;
    const name = unquote(pkgLine[1]);
    let version = null;
    for (let j = i + 1; j < Math.min(i + 8, lines.length); j += 1) {
      const vm = lines[j].match(/^        version:\s+(.+)$/);
      if (vm) {
        version = unquote(vm[1]);
        break;
      }
      if (/^      \S/.test(lines[j])) break;
    }
    if (version) out.get(current).set(name, version);
  }
  return out;
}

/**
 * snapshots: keys may be quoted for scoped packages.
 * dependency values are version refs (may include peer suffixes).
 */
function parseSnapshots() {
  /** @type {Map<string, Map<string, string>>} snapshotKey -> deps */
  const snaps = new Map();
  let i = 0;
  while (i < lines.length && lines[i] !== "snapshots:") i += 1;
  if (i >= lines.length) return snaps;
  i += 1;
  let currentKey = null;
  let inDeps = false;
  for (; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[A-Za-z]/.test(line)) break;
    const keyMatch = line.match(/^  (.+):(?:\s*\{\})?$/);
    if (keyMatch && !line.startsWith("    ")) {
      const raw = unquote(keyMatch[1].replace(/:\s*\{\}$/, "").replace(/:$/, ""));
      // line was like `  foo@1: {}` already handled by regex capturing
      let key = unquote(keyMatch[1]);
      if (key.endsWith(": {}")) key = key.slice(0, -4);
      // better: re-parse
      const m2 = line.match(/^  (.+):\s*(\{\})?$/);
      key = unquote(m2[1]);
      currentKey = key;
      if (!snaps.has(currentKey)) snaps.set(currentKey, new Map());
      inDeps = false;
      if (m2[2]) {
        // empty object — no deps
        currentKey = key;
      }
      continue;
    }
    if (!currentKey) continue;
    if (line === "    dependencies:") {
      inDeps = true;
      continue;
    }
    if (/^    [a-zA-Z]/.test(line) && line.endsWith(":")) {
      inDeps = false;
      continue;
    }
    if (inDeps) {
      const dm = line.match(/^      (.+):\s+(.+)$/);
      if (dm) snaps.get(currentKey).set(unquote(dm[1]), unquote(dm[2]));
    }
  }
  return snaps;
}

function findSnapshotKey(snaps, name, versionRef) {
  if (snaps.has(`${name}@${versionRef}`)) return `${name}@${versionRef}`;
  const base = versionRef.split("(")[0];
  if (snaps.has(`${name}@${base}`)) return `${name}@${base}`;
  // peer-suffixed keys start with name@version
  let fallback = null;
  for (const key of snaps.keys()) {
    if (!key.startsWith(`${name}@`)) continue;
    const { version } = parseNameVersion(key);
    if (version === base || key.startsWith(`${name}@${base}`)) {
      if (versionRef.includes("(") && key.includes(versionRef)) return key;
      fallback = fallback || key;
    }
  }
  return fallback;
}

function collectTree(importers, snaps, startImporters) {
  const acc = new Map();
  const queue = [];
  const seenWs = new Set();

  function enqueueImporter(path) {
    if (!importers.has(path) || seenWs.has(path)) return;
    seenWs.add(path);
    for (const [name, ver] of importers.get(path)) {
      if (name.startsWith("@agentlint/")) {
        const next = WORKSPACE_MAP[name];
        if (next) enqueueImporter(next);
      } else if (!String(ver).startsWith("link:")) {
        queue.push([name, ver]);
      }
    }
  }

  for (const p of startImporters) enqueueImporter(p);

  while (queue.length) {
    const [name, versionRef] = queue.shift();
    const key = findSnapshotKey(snaps, name, versionRef);
    if (!key) {
      // still record leaf from version ref
      const base = versionRef.split("(")[0];
      const id = `${name}@${base}`;
      if (!acc.has(id)) {
        acc.set(id, {
          type: "library",
          name,
          version: base,
          purl: `pkg:npm/${name.startsWith("@") ? name.replace("/", "%2F") : name}@${base}`,
        });
      }
      continue;
    }
    const { name: n, version: v } = parseNameVersion(key);
    const id = `${n}@${v}`;
    if (acc.has(id)) continue;
    acc.set(id, {
      type: "library",
      name: n,
      version: v,
      purl: `pkg:npm/${n.startsWith("@") ? n.replace("/", "%2F") : n}@${v}`,
    });
    const deps = snaps.get(key) || new Map();
    for (const [dn, dv] of deps) queue.push([dn, dv]);
  }

  return [...acc.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

const importers = parseImporters();
const snaps = parseSnapshots();

if (!importers.has("apps/api") || importers.get("apps/api").size === 0) {
  console.error("Failed to parse apps/api importer");
  process.exit(1);
}
if (snaps.size < 10) {
  console.error(`Failed to parse snapshots (count=${snaps.size})`);
  process.exit(1);
}

const targets = {
  api: ["apps/api"],
  web: ["apps/web"],
  migrate: ["packages/database"],
  workspace: [...importers.keys()],
};

const generatedAt = new Date().toISOString();
const index = {
  generatedAt,
  lockfile: "pnpm-lock.yaml",
  snapshotCount: snaps.size,
  artifacts: [],
};

for (const [name, starts] of Object.entries(targets)) {
  const components = collectTree(importers, snaps, starts);
  const bom = {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      timestamp: generatedAt,
      component: {
        type: "application",
        name: name === "workspace" ? "agentlint" : `agentlint-${name}`,
        version: "0.1.0",
      },
      tools: [{ name: "agentlint-generate-sbom", version: "0.1.4" }],
      properties: [
        { name: "agentlint:source", value: "pnpm-lock.yaml importers+snapshots" },
        { name: "agentlint:scope", value: name },
      ],
    },
    components,
  };
  const rel = `reports/sbom/${name}-deps.cdx.json`;
  const body = JSON.stringify(bom, null, 2) + "\n";
  writeFileSync(join(root, rel), body);
  index.artifacts.push({
    name,
    path: rel,
    componentCount: components.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  });
  console.log(`${name}: ${components.length} components -> ${rel}`);
}

writeFileSync(join(outDir, "index.json"), JSON.stringify(index, null, 2) + "\n");

const api = JSON.parse(readFileSync(join(outDir, "api-deps.cdx.json"), "utf8"));
const apiNames = new Set(api.components.map((c) => c.name));
let failed = false;
for (const must of ["express", "drizzle-orm", "pg", "ioredis", "body-parser"]) {
  if (!apiNames.has(must)) {
    console.error(`SBOM sanity failed: missing ${must} in api tree`);
    failed = true;
  }
}
if (api.components.length < 40) {
  console.error(`SBOM sanity failed: api tree too small (${api.components.length})`);
  failed = true;
}
if (failed) process.exit(1);
console.log("Wrote reports/sbom/index.json");
