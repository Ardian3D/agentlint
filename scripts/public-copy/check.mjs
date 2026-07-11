#!/usr/bin/env node
/**
 * AgentLint public-copy scanner.
 * Run: node scripts/public-copy/check.mjs
 *      pnpm test:public-copy
 *
 * Scans public product surfaces for forbidden competition language.
 * Internal paths (docs/internal, reports, etc.) are excluded.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..");
const dictPath = path.join(__dirname, "forbidden-terms.json");

const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".md",
  ".mdx",
  ".json",
  ".html",
  ".css",
  ".svg",
  ".txt",
  ".yml",
  ".yaml",
  ".toml",
]);

const DEFAULT_EXCLUDE_SEGMENTS = [
  "docs/internal",
  "reports",
  "submission-checklist",
  "launch-notes/internal",
  "node_modules",
  ".next",
  "dist",
  "coverage",
  ".git",
  "design-references",
  "scripts/public-copy",
];

/** @param {string} filePath */
export function isTextFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) return true;
  const base = path.basename(filePath).toLowerCase();
  return base === "readme" || base.startsWith("readme.");
}

/**
 * @param {string} relPosix
 * @param {string[]} segments
 */
export function shouldExclude(relPosix, segments = DEFAULT_EXCLUDE_SEGMENTS) {
  const normalized = relPosix.replace(/\\/g, "/").toLowerCase();
  return segments.some((seg) => {
    const s = seg.replace(/\\/g, "/").toLowerCase();
    return (
      normalized === s ||
      normalized.startsWith(s + "/") ||
      normalized.includes("/" + s + "/")
    );
  });
}

/**
 * @param {string} dir
 * @param {string} rootDir
 * @param {string[]} excludeSegments
 * @param {string[]} files
 */
export function walk(dir, rootDir, excludeSegments, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(rootDir, full);
    if (shouldExclude(rel, excludeSegments)) continue;
    if (entry.isDirectory()) {
      walk(full, rootDir, excludeSegments, files);
    } else if (entry.isFile() && isTextFile(full)) {
      files.push(full);
    }
  }
  return files;
}

/**
 * Paths considered public product surfaces.
 * @param {string} rootDir
 * @param {string[]} excludeSegments
 */
export function collectTargets(rootDir = root, excludeSegments = DEFAULT_EXCLUDE_SEGMENTS) {
  const candidates = [
    path.join(rootDir, "apps", "web", "app"),
    path.join(rootDir, "apps", "web", "components"),
    path.join(rootDir, "apps", "web", "public"),
    path.join(rootDir, "docs", "public"),
    path.join(rootDir, "README.md"),
    path.join(rootDir, "brand-assets"),
  ];
  const files = [];
  for (const c of candidates) {
    if (!fs.existsSync(c)) continue;
    const st = fs.statSync(c);
    if (st.isDirectory()) walk(c, rootDir, excludeSegments, files);
    else if (st.isFile() && isTextFile(c)) files.push(c);
  }
  return files;
}

/**
 * @param {{ rootDir?: string, dictPath?: string, silent?: boolean }} [options]
 * @returns {{ ok: boolean, targets: string[], matches: Array<{file: string, line: number, term: string, excerpt: string}>, termsCount: number }}
 */
export function scanPublicCopy(options = {}) {
  const rootDir = options.rootDir ?? root;
  const dictionaryPath = options.dictPath ?? dictPath;
  const raw = fs.readFileSync(dictionaryPath, "utf8");
  const dict = JSON.parse(raw);
  const excludeSegments = [
    ...DEFAULT_EXCLUDE_SEGMENTS,
    ...(dict.excludePathSegments || []),
  ];
  // Deduplicate exclude segments
  const uniqueExclude = [...new Set(excludeSegments.map((s) => s.replace(/\\/g, "/")))];

  const terms = (dict.terms || []).map((t) => String(t));
  const patterns = (dict.phrasePatterns || []).map(
    (p) => new RegExp(p, dict.caseInsensitive ? "gi" : "g"),
  );

  const targets = collectTargets(rootDir, uniqueExclude);
  const matches = [];

  for (const file of targets) {
    const rel = path.relative(rootDir, file);
    if (shouldExclude(rel, uniqueExclude)) continue;
    let content;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const hay = dict.caseInsensitive ? line.toLowerCase() : line;
      for (const term of terms) {
        const needle = dict.caseInsensitive ? term.toLowerCase() : term;
        if (hay.includes(needle)) {
          matches.push({
            file: rel.replace(/\\/g, "/"),
            line: idx + 1,
            term,
            excerpt: line.trim().slice(0, 200),
          });
        }
      }
      for (const re of patterns) {
        re.lastIndex = 0;
        if (re.test(line)) {
          matches.push({
            file: rel.replace(/\\/g, "/"),
            line: idx + 1,
            term: re.source,
            excerpt: line.trim().slice(0, 200),
          });
        }
      }
    });
  }

  return {
    ok: matches.length === 0,
    targets: targets.map((t) => path.relative(rootDir, t).replace(/\\/g, "/")),
    matches,
    termsCount: terms.length,
  };
}

function isMain() {
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
  return entry === fileURLToPath(import.meta.url);
}

if (isMain()) {
  const result = scanPublicCopy();

  if (result.targets.length === 0) {
    console.log("public-copy: no public surfaces found yet.");
    console.log("public-copy: dictionary loaded with", result.termsCount, "terms.");
    console.log("public-copy: PASS (nothing public to violate identity policy).");
    process.exit(0);
  }

  if (!result.ok) {
    console.error("public-copy: FAIL — forbidden competition language on public surfaces:\n");
    for (const m of result.matches) {
      console.error(`  ${m.file}:${m.line}  [${m.term}]  ${m.excerpt}`);
    }
    console.error(`\npublic-copy: ${result.matches.length} match(es).`);
    process.exit(1);
  }

  console.log(`public-copy: scanned ${result.targets.length} file(s).`);
  console.log("public-copy: PASS");
  process.exit(0);
}
