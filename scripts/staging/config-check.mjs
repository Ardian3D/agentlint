/**
 * Staging configuration validation (Phase 9-D).
 *
 * Reports only configured / missing / invalid — never prints secret values.
 *
 * Usage:
 *   pnpm staging:config:check
 *   pnpm staging:config:check -- --env-file path/to/.env.staging
 *   pnpm staging:config:check -- --allow-partial   # inventory mode (exit 1 still if invalid present)
 *
 * Environment may also be supplied via process.env (operator CI secrets).
 * No network calls. No deployment.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  REPO_ROOT,
  parseArgs,
  parseEnvFile,
  isPresent,
  validateHttpsOrigin,
  validatePersistenceHashSecret,
  validateOperatorToken,
  validatePaymentNetworkConsistency,
  validateWorkerReplicaPolicy,
  validateNoNextPublicSecrets,
  validateCorsAllowlist,
  secretStatus,
  REQUIRED_STAGING_NON_SECRET,
  REQUIRED_STAGING_SECRETS,
} from "./lib.mjs";

/**
 * @typedef {{ id: string, ok: boolean, status: "configured" | "missing" | "invalid" | "warning", detail: string }} CheckResult
 */

/**
 * @param {Record<string, string | undefined>} env
 * @returns {CheckResult[]}
 */
export function runStagingConfigChecks(env) {
  /** @type {CheckResult[]} */
  const results = [];

  function add(id, ok, status, detail) {
    results.push({ id, ok, status, detail });
  }

  // --- NODE_ENV ---
  const nodeEnv = (env.NODE_ENV ?? "").trim();
  if (nodeEnv !== "production") {
    add(
      "NODE_ENV",
      false,
      nodeEnv ? "invalid" : "missing",
      nodeEnv
        ? `must be production for staging runtime images (got non-secret label: ${nodeEnv === "development" || nodeEnv === "test" ? nodeEnv : "other"})`
        : "missing",
    );
  } else {
    add("NODE_ENV", true, "configured", "production");
  }

  // APP_ENV informational
  const appEnv = (env.APP_ENV ?? "").trim();
  if (appEnv && appEnv !== "staging" && appEnv !== "production") {
    add("APP_ENV", true, "warning", `unusual APP_ENV (expected staging|production)`);
  } else if (appEnv) {
    add("APP_ENV", true, "configured", appEnv);
  } else {
    add("APP_ENV", true, "warning", "optional; recommend APP_ENV=staging");
  }

  // Origins
  for (const key of ["WEB_BASE_URL", "API_BASE_URL", "NEXT_PUBLIC_API_BASE_URL"]) {
    const r = validateHttpsOrigin(env[key]);
    if (!r.ok) {
      add(key, false, isPresent(env[key]) ? "invalid" : "missing", r.reason ?? "invalid");
    } else {
      add(key, true, "configured", "https origin ok");
    }
  }

  // REPORT_PUBLIC_BASE_URL may include path
  if (isPresent(env.REPORT_PUBLIC_BASE_URL)) {
    const r = validateHttpsOrigin(env.REPORT_PUBLIC_BASE_URL, { allowPath: true });
    if (!r.ok) {
      add("REPORT_PUBLIC_BASE_URL", false, "invalid", r.reason ?? "invalid");
    } else {
      add("REPORT_PUBLIC_BASE_URL", true, "configured", "https url ok");
    }
  } else {
    add(
      "REPORT_PUBLIC_BASE_URL",
      true,
      "warning",
      "optional; defaults often derive from WEB_BASE_URL",
    );
  }

  // CORS
  const cors = validateCorsAllowlist(env);
  if (!cors.ok) {
    add(
      "CORS_ORIGINS",
      false,
      isPresent(env.CORS_ORIGINS) ? "invalid" : "missing",
      cors.reason ?? "invalid",
    );
  } else {
    add("CORS_ORIGINS", true, "configured", "allowlist ok (no wildcard)");
  }

  // TRUST_PROXY
  const trust = String(env.TRUST_PROXY ?? "").toLowerCase();
  if (trust === "true" || trust === "1") {
    add("TRUST_PROXY", true, "configured", "true (ensure platform overwrites X-Forwarded-For)");
  } else if (trust === "false" || trust === "0") {
    add("TRUST_PROXY", true, "warning", "false — only ok without reverse proxy");
  } else if (!isPresent(env.TRUST_PROXY)) {
    add("TRUST_PROXY", true, "warning", "unset — set true behind platform proxy");
  } else {
    add("TRUST_PROXY", false, "invalid", "must be true|false");
  }

  // Secrets (status only)
  for (const key of REQUIRED_STAGING_SECRETS) {
    if (key === "PERSISTENCE_HASH_SECRET") {
      const r = validatePersistenceHashSecret(env[key]);
      add(
        key,
        r.ok,
        r.ok ? "configured" : isPresent(env[key]) ? "invalid" : "missing",
        r.ok ? secretStatus(env[key]) : (r.reason ?? "invalid"),
      );
      continue;
    }
    if (key === "OPERATOR_TOKEN") {
      const r = validateOperatorToken(env[key]);
      add(
        key,
        r.ok,
        r.ok ? "configured" : isPresent(env[key]) ? "invalid" : "missing",
        r.ok ? secretStatus(env[key]) : (r.reason ?? "invalid"),
      );
      continue;
    }
    // DATABASE_URL / REDIS_URL — presence + scheme only
    if (!isPresent(env[key])) {
      add(key, false, "missing", "missing");
    } else {
      const v = env[key].trim();
      if (key === "DATABASE_URL") {
        const ok = /^postgres(ql)?:\/\//i.test(v);
        add(
          key,
          ok,
          ok ? "configured" : "invalid",
          ok ? secretStatus(v) : "must_be_postgresql_url",
        );
      } else if (key === "REDIS_URL") {
        const ok = /^rediss?:\/\//i.test(v);
        add(key, ok, ok ? "configured" : "invalid", ok ? secretStatus(v) : "must_be_redis_url");
      }
    }
  }

  // Workers / replicas
  const workers = validateWorkerReplicaPolicy(env);
  if (!workers.ok) {
    add("START_WORKERS_POLICY", false, "invalid", workers.reason ?? "invalid");
  } else {
    add("START_WORKERS_POLICY", true, "configured", "START_WORKERS=true; replica policy ok");
  }

  // Explicit replica annotation (operator checklist)
  if (isPresent(env.API_REPLICA_COUNT)) {
    add(
      "API_REPLICA_COUNT",
      String(env.API_REPLICA_COUNT).trim() === "1",
      String(env.API_REPLICA_COUNT).trim() === "1" ? "configured" : "invalid",
      String(env.API_REPLICA_COUNT).trim() === "1" ? "1" : "must_be_1",
    );
  } else {
    add(
      "API_REPLICA_COUNT",
      true,
      "warning",
      "unset — operator must pin hosting replica count to 1",
    );
  }

  // NEXT_PUBLIC secrets
  const np = validateNoNextPublicSecrets(env);
  if (!np.ok) {
    add("NEXT_PUBLIC_SECRETS", false, "invalid", `forbidden keys: ${np.violations.join(", ")}`);
  } else {
    add("NEXT_PUBLIC_SECRETS", true, "configured", "no secret names under NEXT_PUBLIC_*");
  }

  // AI (optional; if enabled require key present but never print)
  const aiOn = String(env.AI_ENRICHMENT_ENABLED ?? "false").toLowerCase() === "true";
  if (aiOn) {
    if (!isPresent(env.DEEPSEEK_API_KEY) || /REPLACE/i.test(env.DEEPSEEK_API_KEY)) {
      add("AI_CONFIG", false, "invalid", "AI_ENRICHMENT_ENABLED=true but DEEPSEEK_API_KEY missing");
    } else {
      add("AI_CONFIG", true, "configured", "AI enabled; key present (not printed)");
    }
  } else {
    add(
      "AI_CONFIG",
      true,
      "configured",
      "AI_ENRICHMENT_ENABLED=false (recommended for first smoke)",
    );
  }

  // Payment
  const pay = validatePaymentNetworkConsistency(env);
  const x402On = String(env.X402_ENABLED ?? "false").toLowerCase() === "true";
  if (!pay.ok) {
    add("X402_POLICY", false, "invalid", pay.reason ?? "invalid");
  } else if (x402On) {
    add("X402_POLICY", true, "configured", "enabled testnet-consistent (credentials not printed)");
  } else {
    add(
      "X402_POLICY",
      true,
      "configured",
      "X402_ENABLED=false (recommended until unpaid 402 path verified)",
    );
  }

  // Forbidden development flags
  if (String(env.ALLOW_PRIVATE_TARGETS ?? "").toLowerCase() === "true") {
    add("ALLOW_PRIVATE_TARGETS", false, "invalid", "must not be true in staging/production");
  } else {
    add("ALLOW_PRIVATE_TARGETS", true, "configured", "not enabled");
  }

  if (isPresent(env.TEST_DATABASE_URL)) {
    add("TEST_DATABASE_URL", false, "invalid", "must not set TEST_DATABASE_URL on staging");
  } else {
    add("TEST_DATABASE_URL", true, "configured", "absent");
  }

  // Align NEXT_PUBLIC_API_BASE_URL with API_BASE_URL when both set
  if (isPresent(env.API_BASE_URL) && isPresent(env.NEXT_PUBLIC_API_BASE_URL)) {
    try {
      const a = new URL(env.API_BASE_URL).origin;
      const b = new URL(env.NEXT_PUBLIC_API_BASE_URL).origin;
      if (a !== b) {
        add(
          "API_ORIGIN_ALIGNMENT",
          false,
          "invalid",
          "API_BASE_URL origin must match NEXT_PUBLIC_API_BASE_URL",
        );
      } else {
        add("API_ORIGIN_ALIGNMENT", true, "configured", "api origins aligned");
      }
    } catch {
      // already covered by origin checks
    }
  }

  // Retention defaults (informational)
  add(
    "RETENTION_DEFAULTS",
    true,
    "configured",
    `REPORT_RETENTION_DAYS=${env.REPORT_RETENTION_DAYS ?? "90(default)"}; apply remains operator-confirmed`,
  );

  return results;
}

/**
 * @param {string[]} argv
 */
export function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  /** @type {Record<string, string | undefined>} */
  let env = { ...process.env };

  if (typeof args["env-file"] === "string") {
    const path =
      args["env-file"].startsWith("/") || /^[A-Za-z]:/.test(args["env-file"])
        ? args["env-file"]
        : join(REPO_ROOT, args["env-file"]);
    const fileEnv = parseEnvFile(path);
    env = { ...env, ...fileEnv };
  } else {
    // Optional default staging template path (placeholders only — will fail strength checks)
    const defaultPath = join(REPO_ROOT, ".env.staging.example");
    if (existsSync(defaultPath) && args["use-example"] === true) {
      env = { ...env, ...parseEnvFile(defaultPath) };
    }
  }

  const results = runStagingConfigChecks(env);
  let fail = 0;
  let warn = 0;

  console.log("AgentLint staging config check (secrets never printed)\n");

  for (const r of results) {
    const mark = r.ok ? (r.status === "warning" ? "WARN" : "PASS") : "FAIL";
    if (!r.ok) fail++;
    if (r.status === "warning") warn++;
    console.log(`[${mark}] ${r.id}: ${r.detail}`);
  }

  // Required inventory presence summary (names only)
  const missingRequired = [...REQUIRED_STAGING_NON_SECRET, ...REQUIRED_STAGING_SECRETS].filter(
    (k) => !isPresent(env[k]),
  );

  if (missingRequired.length) {
    console.log(`\nMissing required names: ${missingRequired.join(", ")}`);
  }

  console.log(`\nSummary: fail=${fail} warn=${warn} checks=${results.length}`);

  if (fail > 0) {
    console.error("\nStaging config check FAILED — fix invalid/missing before deploy.");
    process.exitCode = 1;
    return 1;
  }

  console.log("\nStaging config check PASSED (operator must still pin replica count=1 on host).");
  process.exitCode = 0;
  return 0;
}

const isDirect =
  process.argv[1] &&
  (process.argv[1].endsWith("config-check.mjs") ||
    process.argv[1].replace(/\\/g, "/").endsWith("scripts/staging/config-check.mjs"));

if (isDirect) {
  main();
}
