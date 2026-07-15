#!/usr/bin/env node
/**
 * Phase 9-C: local container vulnerability scan + SBOM generation via Trivy
 * (docker run aquasec/trivy). Does not upload private images to external SaaS.
 *
 * Usage:
 *   node scripts/supply-chain/scan-images.mjs
 *   node scripts/supply-chain/scan-images.mjs --sbom-only
 *
 * Requires Docker. Writes under reports/image-scans/ and reports/sbom/.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const TRIVY_IMAGE = process.env.TRIVY_IMAGE || "aquasec/trivy:0.72.0";
const IMAGES = [
  { name: "api", ref: "agentlint-api:packaging" },
  { name: "web", ref: "agentlint-web:packaging" },
  { name: "migrate", ref: "agentlint-migrate:packaging" },
];

const scanDir = join(root, "reports", "image-scans");
const sbomDir = join(root, "reports", "sbom");
mkdirSync(scanDir, { recursive: true });
mkdirSync(sbomDir, { recursive: true });

const sbomOnly = process.argv.includes("--sbom-only");

function docker(...args) {
  const r = spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    shell: false,
  });
  return r;
}

function trivy(args) {
  // Mount docker.sock so trivy can read local images without pushing them.
  return docker(
    "run",
    "--rm",
    "-v",
    "/var/run/docker.sock:/var/run/docker.sock",
    "-v",
    `${scanDir.replace(/\\/g, "/")}:/out-scans`,
    "-v",
    `${sbomDir.replace(/\\/g, "/")}:/out-sbom`,
    TRIVY_IMAGE,
    ...args,
  );
}

function summarize(scanPath) {
  if (!existsSync(scanPath)) return { critical: 0, high: 0, appHigh: [], osHigh: [] };
  const data = JSON.parse(readFileSync(scanPath, "utf8"));
  let critical = 0;
  let high = 0;
  const appHigh = [];
  const osHigh = [];
  for (const r of data.Results || []) {
    for (const v of r.Vulnerabilities || []) {
      if (v.Severity === "CRITICAL") critical += 1;
      if (v.Severity === "HIGH") high += 1;
      if (v.Severity === "CRITICAL" || v.Severity === "HIGH") {
        const row = {
          severity: v.Severity,
          pkg: v.PkgName,
          version: v.InstalledVersion,
          id: v.VulnerabilityID,
          fix: v.FixedVersion || null,
          path: v.PkgPath || null,
          class: r.Class,
        };
        if (
          r.Class === "lang-pkgs" &&
          !(v.PkgPath || "").includes("usr/local/lib/node_modules/npm")
        ) {
          appHigh.push(row);
        } else if (r.Class === "os-pkgs") {
          osHigh.push(row);
        } else {
          appHigh.push(row);
        }
      }
    }
  }
  return { critical, high, appHigh, osHigh };
}

const summary = {
  scanner: TRIVY_IMAGE,
  generatedAt: new Date().toISOString(),
  images: {},
};

for (const img of IMAGES) {
  const inspect = docker("image", "inspect", img.ref, "--format", "{{.Id}}|{{.RepoDigests}}");
  const idLine = (inspect.stdout || "").trim();
  const [imageId, digests] = idLine.split("|");

  if (!sbomOnly) {
    const outScan = `/out-scans/${img.name}-trivy.json`;
    console.log(`Scanning ${img.ref} ...`);
    const r = trivy([
      "image",
      "--severity",
      "CRITICAL,HIGH",
      "--format",
      "json",
      "--output",
      outScan,
      "--timeout",
      "15m",
      img.ref,
    ]);
    if (r.status !== 0) {
      console.error(r.stderr || r.stdout);
      process.exitCode = 1;
    }
  }

  const localScan = join(scanDir, `${img.name}-trivy.json`);
  const stats = summarize(localScan);

  console.log(`SBOM ${img.ref} ...`);
  const outSbom = `/out-sbom/${img.name}.cdx.json`;
  const s = trivy([
    "image",
    "--format",
    "cyclonedx",
    "--output",
    outSbom,
    "--timeout",
    "15m",
    img.ref,
  ]);
  if (s.status !== 0) {
    console.error(s.stderr || s.stdout);
    process.exitCode = 1;
  }

  summary.images[img.name] = {
    ref: img.ref,
    imageId: imageId || null,
    repoDigests: digests || null,
    scanPath: `reports/image-scans/${img.name}-trivy.json`,
    sbomPath: `reports/sbom/${img.name}.cdx.json`,
    critical: stats.critical,
    high: stats.high,
    appLayerCriticalHigh: stats.appHigh,
    osCriticalHighCount: stats.osHigh.length,
  };
}

writeFileSync(join(scanDir, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
