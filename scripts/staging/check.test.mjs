/**
 * Offline unit tests for staging config check and smoke arg validation.
 * No network, no Docker, no secrets printed.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateHttpsOrigin,
  validatePersistenceHashSecret,
  validateOperatorToken,
  validatePaymentNetworkConsistency,
  validateWorkerReplicaPolicy,
  validateNoNextPublicSecrets,
  validateCorsAllowlist,
  validateSmokeArgs,
  secretStatus,
  parseEnvFile,
} from "./lib.mjs";
import { runStagingConfigChecks } from "./config-check.mjs";
import { validateSmokeCli, sanitizeSnippet, responseLooksSecretLeaking } from "./smoke.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

const STRONG_HASH = "a".repeat(16) + "b".repeat(16) + "c1d2e3f4"; // 36 chars mixed
const STRONG_TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

function validStagingEnv(overrides = {}) {
  return {
    NODE_ENV: "production",
    APP_ENV: "staging",
    WEB_BASE_URL: "https://staging.agentlint.example",
    API_BASE_URL: "https://api-staging.agentlint.example",
    NEXT_PUBLIC_API_BASE_URL: "https://api-staging.agentlint.example",
    CORS_ORIGINS: "https://staging.agentlint.example",
    TRUST_PROXY: "true",
    DATABASE_URL: "postgresql://user:pass@private-host:5432/agentlint?sslmode=require",
    REDIS_URL: "rediss://:pass@private-redis:6379",
    PERSISTENCE_HASH_SECRET: STRONG_HASH,
    OPERATOR_TOKEN: STRONG_TOKEN,
    START_WORKERS: "true",
    API_REPLICA_COUNT: "1",
    AI_ENRICHMENT_ENABLED: "false",
    X402_ENABLED: "false",
    ...overrides,
  };
}

describe("staging lib validators", () => {
  it("rejects localhost and non-https origins", () => {
    assert.equal(validateHttpsOrigin("http://staging.example").ok, false);
    assert.equal(validateHttpsOrigin("https://localhost:3000").ok, false);
    assert.equal(validateHttpsOrigin("https://127.0.0.1").ok, false);
    assert.equal(validateHttpsOrigin("https://staging.agentlint.example").ok, true);
  });

  it("rejects weak hash secrets and accepts strong", () => {
    assert.equal(
      validatePersistenceHashSecret("agentlint-local-dev-persistence-hash-secret").ok,
      false,
    );
    assert.equal(validatePersistenceHashSecret("short").ok, false);
    assert.equal(validatePersistenceHashSecret(STRONG_HASH).ok, true);
  });

  it("validates operator token strength", () => {
    assert.equal(validateOperatorToken("short").ok, false);
    assert.equal(validateOperatorToken("a".repeat(64)).ok, false);
    assert.equal(validateOperatorToken(STRONG_TOKEN).ok, true);
  });

  it("enforces payment testnet policy when enabled", () => {
    assert.equal(validatePaymentNetworkConsistency({ X402_ENABLED: "false" }).ok, true);
    assert.equal(
      validatePaymentNetworkConsistency({
        X402_ENABLED: "true",
        X402_NETWORK: "eip155:196",
        X402_CHAIN_ID: "196",
        X402_PAY_TO: "0xabc",
      }).ok,
      false,
    );
    assert.equal(
      validatePaymentNetworkConsistency({
        X402_ENABLED: "true",
        X402_NETWORK: "eip155:1952",
        X402_CHAIN_ID: "1952",
        X402_PAY_TO: "0xabc",
      }).ok,
      true,
    );
  });

  it("enforces START_WORKERS and replica policy", () => {
    assert.equal(validateWorkerReplicaPolicy({ START_WORKERS: "true" }).ok, true);
    assert.equal(validateWorkerReplicaPolicy({ START_WORKERS: "false" }).ok, false);
    assert.equal(
      validateWorkerReplicaPolicy({ START_WORKERS: "true", API_REPLICA_COUNT: "2" }).ok,
      false,
    );
  });

  it("rejects NEXT_PUBLIC secrets", () => {
    const r = validateNoNextPublicSecrets({
      NEXT_PUBLIC_API_BASE_URL: "https://api.example",
      NEXT_PUBLIC_OPERATOR_TOKEN: STRONG_TOKEN,
    });
    assert.equal(r.ok, false);
    assert.ok(r.violations.length > 0);
  });

  it("validates CORS allowlist", () => {
    assert.equal(
      validateCorsAllowlist({
        CORS_ORIGINS: "https://staging.agentlint.example",
        WEB_BASE_URL: "https://staging.agentlint.example",
      }).ok,
      true,
    );
    assert.equal(
      validateCorsAllowlist({
        CORS_ORIGINS: "*",
        WEB_BASE_URL: "https://staging.agentlint.example",
      }).ok,
      false,
    );
  });

  it("secretStatus never includes the value", () => {
    const s = secretStatus("super-secret-value-here-1234567890");
    assert.equal(s.includes("super-secret"), false);
    assert.match(s, /configured\(len=\d+\)/);
  });
});

describe("runStagingConfigChecks", () => {
  it("passes a complete valid staging env", () => {
    const results = runStagingConfigChecks(validStagingEnv());
    const fails = results.filter((r) => !r.ok);
    assert.equal(fails.length, 0, fails.map((f) => `${f.id}:${f.detail}`).join("; "));
  });

  it("fails when required secrets missing", () => {
    const results = runStagingConfigChecks(
      validStagingEnv({
        PERSISTENCE_HASH_SECRET: "",
        OPERATOR_TOKEN: "",
        DATABASE_URL: "",
      }),
    );
    assert.ok(results.some((r) => r.id === "PERSISTENCE_HASH_SECRET" && !r.ok));
    assert.ok(results.some((r) => r.id === "OPERATOR_TOKEN" && !r.ok));
    assert.ok(results.some((r) => r.id === "DATABASE_URL" && !r.ok));
  });

  it("fails localhost origins", () => {
    const results = runStagingConfigChecks(
      validStagingEnv({
        WEB_BASE_URL: "https://localhost:3000",
        CORS_ORIGINS: "https://localhost:3000",
      }),
    );
    assert.ok(results.some((r) => r.id === "WEB_BASE_URL" && !r.ok));
  });

  it("fails NODE_ENV not production", () => {
    const results = runStagingConfigChecks(validStagingEnv({ NODE_ENV: "development" }));
    assert.ok(results.some((r) => r.id === "NODE_ENV" && !r.ok));
  });

  it("fails dev hash secret", () => {
    const results = runStagingConfigChecks(
      validStagingEnv({
        PERSISTENCE_HASH_SECRET: "agentlint-local-dev-persistence-hash-secret",
      }),
    );
    assert.ok(results.some((r) => r.id === "PERSISTENCE_HASH_SECRET" && !r.ok));
  });

  it("fails when API origins misaligned", () => {
    const results = runStagingConfigChecks(
      validStagingEnv({
        API_BASE_URL: "https://api-staging.agentlint.example",
        NEXT_PUBLIC_API_BASE_URL: "https://other.example",
      }),
    );
    assert.ok(results.some((r) => r.id === "API_ORIGIN_ALIGNMENT" && !r.ok));
  });
});

describe("smoke arg validation", () => {
  it("requires https web and api urls", () => {
    const bad = validateSmokeArgs({});
    assert.equal(bad.ok, false);
    const good = validateSmokeArgs({
      webUrl: "https://staging.agentlint.example",
      apiUrl: "https://api-staging.agentlint.example",
    });
    assert.equal(good.ok, true);
  });

  it("rejects localhost and http", () => {
    assert.equal(
      validateSmokeArgs({
        webUrl: "http://staging.example",
        apiUrl: "https://api.example",
      }).ok,
      false,
    );
    assert.equal(
      validateSmokeArgs({
        webUrl: "https://localhost",
        apiUrl: "https://api.example",
      }).ok,
      false,
    );
  });

  it("validateSmokeCli parses flags", () => {
    const r = validateSmokeCli({
      "web-url": "https://staging.agentlint.example",
      "api-url": "https://api-staging.agentlint.example",
    });
    assert.equal(r.ok, true);
  });

  it("sanitizeSnippet redacts bearer tokens", () => {
    const s = sanitizeSnippet("Authorization Bearer abcdefghijklmnop");
    assert.equal(s.includes("abcdefghijklmnop"), false);
  });

  it("responseLooksSecretLeaking detects patterns", () => {
    assert.equal(responseLooksSecretLeaking('{"ok":true}'), false);
    assert.equal(responseLooksSecretLeaking("OPERATOR_TOKEN=abc"), true);
  });
});

describe("staging manifests", () => {
  it("has staging scripts and docs", () => {
    for (const p of [
      "scripts/staging/config-check.mjs",
      "scripts/staging/smoke.mjs",
      "scripts/staging/lib.mjs",
      "docs/internal/PHASE_9_STAGING_PREP.md",
      ".env.staging.example",
    ]) {
      assert.equal(existsSync(join(root, p)), true, p);
    }
  });

  it("package.json exposes staging scripts", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(pkg.scripts["staging:config:check"], "node scripts/staging/config-check.mjs");
    assert.equal(pkg.scripts["staging:smoke"], "node scripts/staging/smoke.mjs");
  });

  it("staging example uses placeholders only", () => {
    const text = readFileSync(join(root, ".env.staging.example"), "utf8");
    assert.match(text, /PLACEHOLDER|REPLACE_|example/i);
    assert.doesNotMatch(text, /sk-[a-zA-Z0-9]{20,}/);
    assert.match(text, /staging\.agentlint\.example/);
  });

  it("parseEnvFile reads staging example without throwing", () => {
    const env = parseEnvFile(join(root, ".env.staging.example"));
    assert.equal(env.NODE_ENV, "production");
    assert.ok(env.WEB_BASE_URL);
  });
});
