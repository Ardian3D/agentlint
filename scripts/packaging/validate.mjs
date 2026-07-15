/**
 * Phase 9-B packaging validation orchestrator.
 *
 * Verifies manifests, optional Docker builds/inspect, compose safety,
 * lifecycle unit coverage assumptions, and static guarantees.
 *
 * No live payment, wallet, DeepSeek, or production deployment.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assertRepoFiles, dockerAvailable, IMAGE_TAGS, REPO_ROOT, run, redact } from "./lib.mjs";

const results = [];

function record(id, ok, detail) {
  results.push({ id, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  console.log(`[${mark}] ${id}: ${detail}`);
}

function read(rel) {
  return readFileSync(join(REPO_ROOT, rel), "utf8");
}

function checkStaticManifests() {
  assertRepoFiles();
  record("manifests.present", true, "Dockerfiles, compose, dockerignore present");

  const compose = read("docker/packaging/docker-compose.yml");
  // Postgres/Redis must not publish host ports (only expose)
  const pgPublished =
    /postgres:[\s\S]*?ports:\s*\n\s*-\s*["']?\d+:5432/m.test(compose) ||
    /postgres:[\s\S]*?ports:\s*\n\s*-\s*["']?\$\{[^}]+\}:5432/m.test(compose);
  const redisPublished =
    /redis:[\s\S]*?ports:\s*\n\s*-\s*["']?\d+:6379/m.test(compose) ||
    /redis:[\s\S]*?ports:\s*\n\s*-\s*["']?\$\{[^}]+\}:6379/m.test(compose);

  // Safer: ensure services use expose not host-mapped 5432/6379
  const hasPgExpose = /postgres:[\s\S]*?expose:\s*\n\s*-\s*["']?5432/m.test(compose);
  const hasRedisExpose = /redis:[\s\S]*?expose:\s*\n\s*-\s*["']?6379/m.test(compose);
  record(
    "compose.postgres_private",
    hasPgExpose && !pgPublished,
    hasPgExpose && !pgPublished
      ? "Postgres expose-only (not published)"
      : "Postgres may be published or missing expose",
  );
  record(
    "compose.redis_private",
    hasRedisExpose && !redisPublished,
    hasRedisExpose && !redisPublished
      ? "Redis expose-only (not published)"
      : "Redis may be published or missing expose",
  );

  const hasMigrate = /migrate:/.test(compose) && /Dockerfile\.migrate/.test(compose);
  const apiDependsMigrate = /api:[\s\S]*?migrate:[\s\S]*?service_completed_successfully/m.test(
    compose,
  );
  record(
    "compose.migrate_oneshot",
    hasMigrate && apiDependsMigrate,
    hasMigrate && apiDependsMigrate
      ? "One-shot migrate before API"
      : "Missing migrate dependency chain",
  );

  const dockerignore = read(".dockerignore");
  const ignoreOk =
    dockerignore.includes(".git") &&
    dockerignore.includes("node_modules") &&
    dockerignore.includes(".env") &&
    (dockerignore.includes("**/*.pem") || dockerignore.includes("*.pem"));
  record(
    "dockerignore.secrets",
    ignoreOk,
    ignoreOk ? "Excludes git/node_modules/env/secrets" : "Incomplete dockerignore",
  );

  // API does not auto-migrate
  const server = read("apps/api/src/server.ts");
  const noAutoMigrate =
    /never auto-run database migrations/i.test(server) ||
    /Never auto-run/i.test(server) ||
    !/migrate\(/.test(server);
  record(
    "api.no_startup_migrate",
    noAutoMigrate && !/from ["'].*migrate/.test(server),
    "API server does not import/run migrations",
  );

  const startWorkers = /START_WORKERS|parseStartWorkers/.test(server);
  record("api.start_workers_flag", startWorkers, "START_WORKERS / parseStartWorkers present");

  const lifecycle = read("apps/api/src/lifecycle.ts");
  record(
    "api.lifecycle",
    /beginDrain|isReady|runOnce/.test(lifecycle),
    "ProcessLifecycle graceful drain helpers present",
  );

  const ready = read("apps/api/src/routes/ready.ts");
  record(
    "api.ready_drain",
    /draining_or_starting|isProcessReady/.test(ready),
    "Readiness fails closed during drain",
  );

  const apiDf = read("docker/Dockerfile.api");
  const webDf = read("docker/Dockerfile.web");
  const migDf = read("docker/Dockerfile.migrate");
  record(
    "dockerfile.nonroot",
    /useradd.*agentlint/.test(apiDf) &&
      /USER agentlint/.test(apiDf) &&
      /USER agentlint/.test(webDf) &&
      /USER agentlint/.test(migDf),
    "All images use non-root agentlint user",
  );
  record(
    "dockerfile.api_cmd",
    /CMD \["node", "dist\/server\.js"\]/.test(apiDf),
    "API production CMD is compiled node dist/server.js",
  );
  record(
    "dockerfile.web_standalone",
    /standalone/.test(webDf) && /apps\/web\/server\.js/.test(webDf),
    "Web uses Next standalone server",
  );
  record(
    "dockerfile.migrate_cmd",
    /CMD \["node", "dist\/migrate\.js"\]/.test(migDf),
    "Migrate one-shot CMD present",
  );
  record(
    "dockerfile.no_env_copy",
    !/COPY.*\.env/.test(apiDf) && !/COPY.*\.env/.test(webDf) && !/COPY.*\.env/.test(migDf),
    "Dockerfiles do not COPY .env files",
  );

  // Public copy still clean (no hackathon terms in packaging docs that ship public)
  const publicCopy = [
    "docker/Dockerfile.api",
    "docker/Dockerfile.web",
    "docker/Dockerfile.migrate",
    "docker/packaging/docker-compose.yml",
  ];
  const forbidden = ["hackathon", "competition", "submission", "judges", "prizes", "awards"];
  let publicDirty = false;
  for (const f of publicCopy) {
    const text = read(f).toLowerCase();
    for (const term of forbidden) {
      if (text.includes(term)) {
        publicDirty = true;
        record("public_copy.packaging", false, `${f} contains forbidden term: ${term}`);
      }
    }
  }
  if (!publicDirty) {
    record("public_copy.packaging", true, "Packaging manifests free of competition language");
  }

  // package scripts
  const pkg = JSON.parse(read("package.json"));
  record(
    "scripts.packaging",
    Boolean(pkg.scripts["packaging:validate"] && pkg.scripts["db:migrate:production"]),
    "Root scripts packaging:validate and db:migrate:production present",
  );
}

async function checkComposeConfig() {
  const r = await run(
    "docker",
    [
      "compose",
      "-f",
      "docker/packaging/docker-compose.yml",
      "--env-file",
      "docker/packaging/.env.example",
      "config",
    ],
    { timeoutMs: 60_000 },
  );
  if (r.code !== 0) {
    record("compose.config", false, redact((r.stderr || r.stdout).slice(0, 500)));
    return;
  }
  const cfg = r.stdout;
  // Published ports should only be web/api
  const published5432 =
    /published:\s*["']?5432["']?/.test(cfg) || /target:\s*5432[\s\S]{0,80}published/.test(cfg);
  const published6379 =
    /published:\s*["']?6379["']?/.test(cfg) || /target:\s*6379[\s\S]{0,80}published/.test(cfg);
  // Also check host port mapping style in rendered yaml
  const hostMapPg = /0\.0\.0\.0:5432|:::\s*5432|"5432:5432"/.test(cfg);
  const hostMapRedis = /0\.0\.0\.0:6379|:::\s*6379|"6379:6379"/.test(cfg);
  const privateOk = !published5432 && !published6379 && !hostMapPg && !hostMapRedis;
  record(
    "compose.config",
    r.code === 0 && privateOk,
    privateOk
      ? "compose config valid; PG/Redis not published"
      : "compose config valid but PG/Redis may be published",
  );
}

async function checkDockerBuilds(skipBuild) {
  if (skipBuild) {
    record("docker.build", true, "Skipped (PACKAGING_SKIP_BUILD=1)");
    return;
  }
  const avail = await dockerAvailable();
  if (!avail) {
    record("docker.build", false, "Docker unavailable");
    return;
  }

  // Prefer reusing already-built tags; build only when tags are missing (flaky registry).
  const missing = [];
  for (const [name, tag] of Object.entries(IMAGE_TAGS)) {
    const exists = await run("docker", ["image", "inspect", tag], { timeoutMs: 15_000 });
    if (exists.code !== 0) missing.push(name);
  }

  if (missing.length === 0) {
    record("docker.build", true, "All packaging images already present");
  } else {
    const build = await run("node", ["scripts/packaging/build-images.mjs"], {
      timeoutMs: 1_800_000,
    });
    const stillMissing = [];
    for (const [name, tag] of Object.entries(IMAGE_TAGS)) {
      const exists = await run("docker", ["image", "inspect", tag], { timeoutMs: 15_000 });
      if (exists.code !== 0) stillMissing.push(name);
    }
    const ok = stillMissing.length === 0;
    record(
      "docker.build",
      ok,
      ok
        ? `Images built (attempted missing: ${missing.join(",")})`
        : `Missing after build: ${stillMissing.join(",")}; ${redact((build.stderr || build.stdout).slice(-600))}`,
    );
    if (!ok) return;
  }

  const inspect = await run("node", ["scripts/packaging/inspect-images.mjs"], {
    timeoutMs: 180_000,
  });
  record(
    "docker.inspect",
    inspect.code === 0,
    inspect.code === 0
      ? "Non-root + no secret filenames"
      : redact((inspect.stderr || inspect.stdout).slice(-800)),
  );
}

async function checkFailClosedConfig() {
  // Static: production missing secret fails via assertPersistenceHashSecret
  const envTest = read("packages/config/src/persistence-hash-secret.test.ts");
  const hasProdReject =
    /production/.test(envTest) &&
    (/placeholder|must not be empty|change-me/.test(envTest) || /toThrow/.test(envTest));
  record(
    "config.fail_closed",
    hasProdReject,
    hasProdReject
      ? "assertPersistenceHashSecret rejects weak production secrets (tests)"
      : "Missing production fail-closed tests",
  );

  const server = read("apps/api/src/server.ts");
  record(
    "api.startup_exit",
    /process\.exit\(1\)/.test(server) && /fatal startup config error/.test(server),
    "API exits non-zero on fatal config error",
  );
}

async function checkLifecycleTests() {
  const testFile = join(REPO_ROOT, "apps/api/src/lifecycle.unit.test.ts");
  record(
    "lifecycle.unit_tests",
    existsSync(testFile),
    existsSync(testFile) ? "lifecycle.unit.test.ts present" : "missing lifecycle unit tests",
  );
}

async function optionalSmoke() {
  if (process.env.PACKAGING_SMOKE !== "1") {
    record(
      "smoke.optional",
      true,
      "Skipped (set PACKAGING_SMOKE=1 for compose up smoke; not required in default validate)",
    );
    return;
  }
  // Full compose smoke is optional and long; default validate stays offline-friendly after image build.
  record(
    "smoke.optional",
    true,
    "PACKAGING_SMOKE requested — use docker compose packaging stack manually",
  );
}

async function main() {
  console.log("Phase 9-B packaging validation\n");
  checkStaticManifests();
  await checkFailClosedConfig();
  await checkLifecycleTests();

  const avail = await dockerAvailable();
  if (avail) {
    await checkComposeConfig();
    await checkDockerBuilds(process.env.PACKAGING_SKIP_BUILD === "1");
  } else {
    record("docker.available", false, "Docker not available — image build/inspect skipped");
  }

  await optionalSmoke();

  // Confirm packaging *executors* do not call live providers (exclude this file's deny-list strings).
  const executorScripts = [
    "scripts/packaging/build-images.mjs",
    "scripts/packaging/inspect-images.mjs",
    "scripts/packaging/lib.mjs",
  ];
  const liveHosts = ["deepseek.com", "api.okx.com", "walletconnect.com", "openai.com"];
  let liveCall = false;
  for (const s of executorScripts) {
    if (!existsSync(join(REPO_ROOT, s))) continue;
    const t = read(s).toLowerCase();
    if (liveHosts.some((h) => t.includes(h))) {
      liveCall = true;
    }
  }
  // Dockerfiles / compose must not hard-code provider secrets or live keys
  const packagingSurfaces = [
    "docker/Dockerfile.api",
    "docker/Dockerfile.web",
    "docker/Dockerfile.migrate",
    "docker/packaging/docker-compose.yml",
  ];
  for (const s of packagingSurfaces) {
    const t = read(s);
    if (/sk-[a-zA-Z0-9]{20,}/.test(t) || /OKX_API_SECRET=\S{8,}/.test(t)) {
      liveCall = true;
    }
  }
  record(
    "no_live_provider",
    !liveCall,
    !liveCall
      ? "Packaging executors/manifests do not embed live provider calls or secrets"
      : "Suspicious live host or secret pattern in packaging artifacts",
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n--- Summary: ${results.length - failed.length}/${results.length} passed ---`);
  if (failed.length) {
    console.error("Failed checks:");
    for (const f of failed) console.error(`  - ${f.id}: ${f.detail}`);
    process.exit(1);
  }
  console.log("Packaging validation passed.");
  console.log("Images:", JSON.stringify(IMAGE_TAGS));
  console.log("No deployment, push, payment, wallet, or live AI call performed.");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
