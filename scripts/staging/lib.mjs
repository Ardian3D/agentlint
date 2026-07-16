/**
 * Shared helpers for staging config check and smoke scripts (Phase 9-D).
 * Never print secret values — only names, lengths, and status codes.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(__dirname, "../..");

/** Production-grade minimum for PERSISTENCE_HASH_SECRET */
export const HASH_SECRET_MIN_LENGTH = 32;

/** Operator token: 64 hex or ≥43 base64url-like */
export const OPERATOR_TOKEN_MIN_ENCODED_LENGTH = 43;

/** Known development / placeholder secrets that must never ship to staging */
export const FORBIDDEN_HASH_SECRETS = new Set([
  "",
  "change-me",
  "changeme",
  "secret",
  "dev-secret",
  "persistence-hash-secret-change-me",
  "agentlint-dev-persistence-hash-secret",
  "agentlint-local-dev-persistence-hash-secret",
  "ci-test-persistence-hash-secret-value",
  "test-secret",
  "password",
  "test-persistence-hash-secret",
  "REPLACE_WITH_OPENSSL_RAND_HEX_32",
]);

/** Names that must never appear as NEXT_PUBLIC_* */
export const FORBIDDEN_NEXT_PUBLIC_SECRET_NAMES = [
  "OPERATOR_TOKEN",
  "DEEPSEEK_API_KEY",
  "OKX_API_KEY",
  "OKX_API_SECRET",
  "OKX_SECRET_KEY",
  "OKX_API_PASSPHRASE",
  "DATABASE_URL",
  "REDIS_URL",
  "PERSISTENCE_HASH_SECRET",
  "ADMIN_AUTH_SECRET",
];

export const REQUIRED_STAGING_NON_SECRET = [
  "NODE_ENV",
  "WEB_BASE_URL",
  "API_BASE_URL",
  "CORS_ORIGINS",
  "NEXT_PUBLIC_API_BASE_URL",
  "START_WORKERS",
];

export const REQUIRED_STAGING_SECRETS = [
  "DATABASE_URL",
  "REDIS_URL",
  "PERSISTENCE_HASH_SECRET",
  "OPERATOR_TOKEN",
];

const PLACEHOLDER_TOKEN_RE =
  /^(change-me|replace-me|todo|xxx|test|password|secret|operator|admin|agentlint|REPLACE_WITH)/i;

/**
 * Parse a simple KEY=VALUE .env file (no shell expansion).
 * Does not print values.
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
export function parseEnvFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Env file not found: ${filePath}`);
  }
  /** @type {Record<string, string>} */
  const out = {};
  const text = readFileSync(filePath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/**
 * @param {string | undefined} value
 * @returns {boolean}
 */
export function isPresent(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * HTTPS origin only (scheme + host, optional port). Rejects localhost and loopback.
 * @param {string} value
 * @param {{ allowPath?: boolean }} [opts]
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validateHttpsOrigin(value, opts = {}) {
  if (!isPresent(value)) {
    return { ok: false, reason: "missing" };
  }
  const raw = value.trim();
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "not_a_url" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, reason: "must_be_https" };
  }
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "::1" ||
    host.endsWith(".localhost")
  ) {
    return { ok: false, reason: "localhost_forbidden_in_staging" };
  }
  if (!opts.allowPath && url.pathname && url.pathname !== "/") {
    // Origins for CORS/WEB/API should not include paths (except REPORT_PUBLIC_BASE_URL)
    return { ok: false, reason: "origin_must_not_include_path" };
  }
  return { ok: true };
}

/**
 * @param {string | undefined} secret
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validatePersistenceHashSecret(secret) {
  if (!isPresent(secret)) {
    return { ok: false, reason: "missing" };
  }
  const value = secret.trim();
  if (value.length < HASH_SECRET_MIN_LENGTH) {
    return { ok: false, reason: "too_short" };
  }
  if (FORBIDDEN_HASH_SECRETS.has(value) || FORBIDDEN_HASH_SECRETS.has(value.toLowerCase())) {
    return { ok: false, reason: "dev_or_placeholder_forbidden" };
  }
  if (/^(change.?me|replace.?me|your.?secret|todo|xxx+|sample|test)/i.test(value)) {
    return { ok: false, reason: "dev_or_placeholder_forbidden" };
  }
  return { ok: true };
}

/**
 * Mirrors apps/api operator-auth strength rules (without importing TS).
 * @param {string | undefined} token
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validateOperatorToken(token) {
  if (!isPresent(token)) {
    return { ok: false, reason: "missing" };
  }
  const t = token.trim();
  if (t.length < OPERATOR_TOKEN_MIN_ENCODED_LENGTH) {
    return { ok: false, reason: "too_short" };
  }
  if (PLACEHOLDER_TOKEN_RE.test(t)) {
    return { ok: false, reason: "placeholder_forbidden" };
  }
  if (/^(.)\1+$/.test(t)) {
    return { ok: false, reason: "weak_repeated" };
  }
  if (/^(0123456789|abcdef|abcdefghijklmnopqrstuvwxyz)+$/i.test(t.toLowerCase())) {
    return { ok: false, reason: "weak_sequential" };
  }
  if (/^[0-9a-fA-F]{64,}$/.test(t)) {
    return { ok: true };
  }
  if (/^[A-Za-z0-9_-]{43,}={0,2}$/.test(t)) {
    return { ok: true };
  }
  if (t.length >= 64 && /[A-Za-z]/.test(t) && /[0-9]/.test(t)) {
    return { ok: true };
  }
  return { ok: false, reason: "insufficient_entropy_format" };
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validatePaymentNetworkConsistency(env) {
  const enabled = String(env.X402_ENABLED ?? "false").toLowerCase() === "true";
  if (!enabled) {
    return { ok: true };
  }
  const network = (env.X402_NETWORK ?? "").trim();
  const chainId = (env.X402_CHAIN_ID ?? "").trim();
  // Staging default policy: testnet only (eip155:1952 / 1952)
  if (network === "eip155:196" || chainId === "196") {
    return { ok: false, reason: "mainnet_forbidden_without_separate_po_approval" };
  }
  if (network && chainId) {
    const expected = network.startsWith("eip155:") ? network.slice("eip155:".length) : null;
    if (expected && expected !== chainId) {
      return { ok: false, reason: "network_chain_id_mismatch" };
    }
  }
  if (network && network !== "eip155:1952") {
    return { ok: false, reason: "staging_requires_testnet_eip155_1952_or_disabled" };
  }
  if (chainId && chainId !== "1952") {
    return { ok: false, reason: "staging_requires_chain_id_1952_or_disabled" };
  }
  const payTo = (env.X402_PAY_TO || env.X402_PAY_TO_ADDRESS || "").trim();
  if (!payTo || /REPLACE/i.test(payTo)) {
    return { ok: false, reason: "pay_to_missing_when_enabled" };
  }
  return { ok: true };
}

/**
 * MVP: START_WORKERS must be true; API_REPLICA_COUNT if set must be 1.
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: boolean, reason?: string, detail?: string }}
 */
export function validateWorkerReplicaPolicy(env) {
  const startWorkers = String(env.START_WORKERS ?? "true").toLowerCase();
  if (startWorkers !== "true" && startWorkers !== "1") {
    return {
      ok: false,
      reason: "start_workers_must_be_true_for_mvp_colocated",
      detail: "START_WORKERS must be true on the single API replica (MVP)",
    };
  }
  const replicas = env.API_REPLICA_COUNT ?? env.WEB_SERVICE_REPLICAS;
  if (isPresent(replicas) && String(replicas).trim() !== "1") {
    return {
      ok: false,
      reason: "api_replica_count_must_be_1",
      detail: "MVP forbids horizontal API autoscaling; set replica count to 1",
    };
  }
  return { ok: true };
}

/**
 * Reject secrets leaked into NEXT_PUBLIC_* keys.
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: boolean, violations: string[] }}
 */
export function validateNoNextPublicSecrets(env) {
  /** @type {string[]} */
  const violations = [];
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith("NEXT_PUBLIC_")) continue;
    const upper = key.toUpperCase();
    for (const name of FORBIDDEN_NEXT_PUBLIC_SECRET_NAMES) {
      if (upper.includes(name) || upper === `NEXT_PUBLIC_${name}`) {
        violations.push(key);
      }
    }
    // Heuristic: value looks like a secret material (never print value)
    if (isPresent(value)) {
      const v = value.trim();
      if (/^(sk-|rk_|pk_live|Bearer\s)/i.test(v)) {
        violations.push(`${key} (suspicious value shape)`);
      }
      if (v.length >= 32 && /secret|token|password|api[_-]?key/i.test(key)) {
        violations.push(`${key} (secret-like name)`);
      }
    }
  }
  // Also reject if someone set NEXT_PUBLIC_OPERATOR_TOKEN etc.
  for (const name of FORBIDDEN_NEXT_PUBLIC_SECRET_NAMES) {
    const k = `NEXT_PUBLIC_${name}`;
    if (isPresent(env[k])) {
      if (!violations.includes(k)) violations.push(k);
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * CORS allowlist must include WEB_BASE_URL origin (exact match after normalize).
 * @param {Record<string, string | undefined>} env
 */
export function validateCorsAllowlist(env) {
  const cors = (env.CORS_ORIGINS ?? "").trim();
  const web = (env.WEB_BASE_URL ?? "").trim();
  if (!isPresent(cors)) {
    return { ok: false, reason: "cors_missing" };
  }
  if (cors === "*" || cors.includes("*")) {
    return { ok: false, reason: "wildcard_cors_forbidden" };
  }
  const parts = cors
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const p of parts) {
    const r = validateHttpsOrigin(p);
    if (!r.ok) {
      return { ok: false, reason: `cors_entry_invalid:${r.reason}` };
    }
  }
  if (isPresent(web)) {
    try {
      const webOrigin = new URL(web).origin;
      const ok = parts.some((p) => {
        try {
          return new URL(p).origin === webOrigin;
        } catch {
          return false;
        }
      });
      if (!ok) {
        return { ok: false, reason: "cors_must_include_web_base_url" };
      }
    } catch {
      return { ok: false, reason: "web_base_url_invalid" };
    }
  }
  return { ok: true };
}

/**
 * Safe status line for a secret: never includes the value.
 * @param {string | undefined} value
 */
export function secretStatus(value) {
  if (!isPresent(value)) return "missing";
  return `configured(len=${value.trim().length})`;
}

/**
 * Parse CLI argv into flags.
 * @param {string[]} argv
 * @returns {Record<string, string | boolean>}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

/**
 * Validate smoke CLI URLs (offline-safe).
 * @param {{ webUrl?: string, apiUrl?: string }} opts
 */
export function validateSmokeArgs(opts) {
  /** @type {{ field: string, ok: boolean, reason?: string }[]} */
  const checks = [];
  const web = opts.webUrl;
  const api = opts.apiUrl;
  if (!isPresent(web)) {
    checks.push({ field: "web-url", ok: false, reason: "missing" });
  } else {
    const r = validateHttpsOrigin(web, { allowPath: false });
    checks.push({ field: "web-url", ok: r.ok, reason: r.reason });
  }
  if (!isPresent(api)) {
    checks.push({ field: "api-url", ok: false, reason: "missing" });
  } else {
    const r = validateHttpsOrigin(api, { allowPath: false });
    checks.push({ field: "api-url", ok: r.ok, reason: r.reason });
  }
  if (isPresent(web) && isPresent(api) && web.trim() === api.trim()) {
    checks.push({
      field: "web-api-distinct",
      ok: false,
      reason: "web_and_api_urls_must_differ",
    });
  }
  return {
    ok: checks.every((c) => c.ok),
    checks,
  };
}
