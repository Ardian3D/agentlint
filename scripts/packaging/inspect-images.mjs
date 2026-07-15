/**
 * Inspect packaging images: non-root user, no known secret filenames.
 * Never prints secret contents.
 */
import { IMAGE_TAGS, loadForbiddenNames, run, redact } from "./lib.mjs";

async function imageExists(tag) {
  const r = await run("docker", ["image", "inspect", tag], { timeoutMs: 30_000 });
  return r.code === 0;
}

async function inspectUser(tag) {
  const r = await run("docker", ["image", "inspect", tag, "--format", "{{.Config.User}}"], {
    timeoutMs: 30_000,
  });
  if (r.code !== 0) throw new Error(`inspect user failed for ${tag}`);
  return r.stdout.trim();
}

async function inspectConfig(tag) {
  // Full JSON inspect avoids shell/template quoting issues with {{json .Config}}.
  const r = await run("docker", ["image", "inspect", tag], { timeoutMs: 30_000 });
  if (r.code !== 0) throw new Error(`inspect config failed for ${tag}`);
  const parsed = JSON.parse(r.stdout);
  const img = Array.isArray(parsed) ? parsed[0] : parsed;
  return img?.Config ?? {};
}

/**
 * List files matching forbidden names inside image (names only).
 */
async function findForbiddenFiles(tag, forbidden) {
  const nameArgs = forbidden.names.map((n) => `-name ${JSON.stringify(n)}`).join(" -o ");
  const extArgs = (forbidden.extensions || [])
    .map((e) => `-name ${JSON.stringify("*" + e)}`)
    .join(" -o ");
  const findExpr = [nameArgs, extArgs].filter(Boolean).join(" -o ");
  // Busybox/find may not exist in slim; use node walk instead.
  const script = `
const fs = require('fs');
const path = require('path');
const forbidden = ${JSON.stringify(forbidden.names)};
const exts = ${JSON.stringify(forbidden.extensions || [])};
const hits = [];
function walk(dir, depth) {
  if (depth > 8 || hits.length > 20) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const name = e.name;
    if (forbidden.includes(name)) hits.push(path.join(dir, name));
    if (exts.some((x) => name.endsWith(x))) hits.push(path.join(dir, name));
    if (e.isDirectory() && name !== 'proc' && name !== 'sys' && name !== 'dev') {
      walk(path.join(dir, name), depth + 1);
    }
  }
}
walk('/app', 0);
if (hits.length) { console.log(hits.join('\\n')); process.exit(2); }
console.log('clean');
`;
  const r = await run(
    "docker",
    ["run", "--rm", "--user", "10001:10001", "--entrypoint", "node", tag, "-e", script],
    { timeoutMs: 60_000 },
  );
  return { code: r.code, stdout: r.stdout.trim(), stderr: r.stderr };
}

async function imageSizeMb(tag) {
  const r = await run("docker", ["image", "inspect", tag, "--format", "{{.Size}}"], {
    timeoutMs: 30_000,
  });
  if (r.code !== 0) return null;
  const bytes = Number(r.stdout.trim());
  if (!Number.isFinite(bytes)) return null;
  return Math.round(bytes / (1024 * 1024));
}

async function main() {
  const forbidden = loadForbiddenNames();
  const results = [];
  let failed = false;

  for (const [name, tag] of Object.entries(IMAGE_TAGS)) {
    console.log(`\n==> Inspect ${tag}`);
    if (!(await imageExists(tag))) {
      console.error(`MISSING image ${tag} — run pnpm packaging:build first`);
      failed = true;
      continue;
    }

    const user = await inspectUser(tag);
    const config = await inspectConfig(tag);
    const sizeMb = await imageSizeMb(tag);
    const secretScan = await findForbiddenFiles(tag, forbidden);

    const userOk = user === "agentlint" || user === "10001" || user === "10001:10001";
    const secretOk = secretScan.code === 0 && secretScan.stdout.includes("clean");
    const noRoot = user !== "" && user !== "root" && user !== "0" && user !== "0:0";

    if (!userOk || !noRoot) {
      console.error(`FAIL runtime user is root or unexpected: "${user}"`);
      failed = true;
    } else {
      console.log(`OK non-root user: ${user || "(empty=root FAIL)"}`);
    }

    if (!secretOk) {
      // Print paths only (filenames), never open file contents
      console.error(
        `FAIL secret-like filenames present:\n${redact(secretScan.stdout || secretScan.stderr)}`,
      );
      failed = true;
    } else {
      console.log("OK no known secret filenames under /app");
    }

    // Entrypoint / cmd
    const cmd = config.Cmd || [];
    const entry = config.Entrypoint || [];
    const exposed = config.ExposedPorts ? Object.keys(config.ExposedPorts) : [];

    console.log(
      `  size≈${sizeMb ?? "?"}MB user=${user} cmd=${JSON.stringify(cmd)} expose=${exposed.join(",") || "none"}`,
    );

    results.push({
      name,
      tag,
      user,
      sizeMb,
      cmd,
      entrypoint: entry,
      exposed,
      userOk: userOk && noRoot,
      secretOk,
    });
  }

  console.log("\n==> Image inventory");
  for (const r of results) {
    console.log(
      JSON.stringify({
        name: r.name,
        tag: r.tag,
        approxSizeMb: r.sizeMb,
        runtimeUser: r.user,
        entrypoint: r.entrypoint,
        cmd: r.cmd,
        exposedPorts: r.exposed,
      }),
    );
  }

  if (failed) process.exit(1);
  console.log("\nImage inspection passed.");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
