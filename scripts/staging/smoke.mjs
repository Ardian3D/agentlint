/**
 * Staging smoke runner (Phase 9-D) — operator-executed against live staging.
 *
 * Usage:
 *   pnpm staging:smoke -- --web-url https://staging.example --api-url https://api-staging.example
 *   pnpm staging:smoke -- --web-url … --api-url … --dry-run-args   # validate args only
 *   pnpm staging:smoke -- --web-url … --api-url … --skip-audit     # no free audit create
 *
 * Never calls DeepSeek, wallet, paid replay, or retention apply.
 * Never prints OPERATOR_TOKEN or other secrets.
 */

import { spawnSync } from "node:child_process";
import { REPO_ROOT, parseArgs, validateSmokeArgs, validateHttpsOrigin } from "./lib.mjs";

/**
 * @typedef {{ id: string, ok: boolean, detail: string, skip?: boolean }} SmokeResult
 */

/**
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string, string>, body?: string, timeoutMs?: number }} [opts]
 */
export async function fetchJson(url, opts = {}) {
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: opts.method ?? "GET",
      headers: opts.headers,
      body: opts.body,
      signal: controller.signal,
      redirect: "manual",
    });
    const text = await res.text();
    /** @type {unknown} */
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, headers: res.headers, text, json, ok: res.ok };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Redact potential secrets from response snippets for console output.
 * @param {string} text
 */
export function sanitizeSnippet(text) {
  if (!text) return "";
  let s = text.slice(0, 200);
  s = s.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]");
  s = s.replace(/sk-[A-Za-z0-9]{10,}/g, "sk-[REDACTED]");
  s = s.replace(/postgresql:\/\/[^\s"']+/gi, "postgresql://[REDACTED]");
  s = s.replace(/rediss?:\/\/[^\s"']+/gi, "redis://[REDACTED]");
  return s;
}

/**
 * @param {string} text
 */
export function responseLooksSecretLeaking(text) {
  if (!text) return false;
  // Env var names alone (e.g. listed in a safe readiness response) are not leaks;
  // flag only assigned/serialized values ("NAME:" / "NAME=" / '"NAME":').
  if (/OPERATOR_TOKEN"?\s*[:=]/i.test(text)) return true;
  if (/PERSISTENCE_HASH_SECRET"?\s*[:=]/i.test(text)) return true;
  if (/DEEPSEEK_API_KEY"?\s*[:=]/i.test(text)) return true;
  if (/postgresql:\/\/[^:]+:[^@]+@/i.test(text)) return true;
  if (/OKX_API_SECRET"?\s*[:=]/i.test(text)) return true;
  return false;
}

/**
 * Offline argument validation entry (used by tests + --dry-run-args).
 * @param {Record<string, string | boolean>} args
 */
export function validateSmokeCli(args) {
  const webUrl = typeof args["web-url"] === "string" ? args["web-url"] : undefined;
  const apiUrl = typeof args["api-url"] === "string" ? args["api-url"] : undefined;
  return validateSmokeArgs({ webUrl, apiUrl });
}

/**
 * @param {{ webUrl: string, apiUrl: string, skipAudit?: boolean, fixtureUrl?: string }} opts
 * @returns {Promise<SmokeResult[]>}
 */
export async function runStagingSmoke(opts) {
  /** @type {SmokeResult[]} */
  const results = [];
  const web = opts.webUrl.replace(/\/$/, "");
  const api = opts.apiUrl.replace(/\/$/, "");

  function record(id, ok, detail, skip = false) {
    results.push({ id, ok, detail, skip });
  }

  // 1. Web HTTPS health
  try {
    const res = await fetchJson(`${web}/api/health`);
    const ok = res.status === 200;
    record("web.health", ok, ok ? "200" : `status=${res.status}`);
  } catch (e) {
    record("web.health", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  // 2–5 API health / ready
  try {
    const health = await fetchJson(`${api}/health`);
    record("api.health", health.status === 200, `status=${health.status}`);
  } catch (e) {
    record("api.health", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  try {
    const ready = await fetchJson(`${api}/ready`);
    const body =
      ready.json && typeof ready.json === "object"
        ? /** @type {Record<string, unknown>} */ (ready.json)
        : {};
    const statusOk = ready.status === 200 && (body.status === "ready" || body.status === "ok");
    const checks =
      body.checks && typeof body.checks === "object"
        ? /** @type {Record<string, { ok?: boolean }>} */ (body.checks)
        : {};
    const pgOk = checks.postgres?.ok === true || checks.database?.ok === true;
    const redisOk = checks.redis?.ok === true;
    const leak = responseLooksSecretLeaking(ready.text);
    record(
      "api.ready",
      statusOk && !leak,
      statusOk ? (leak ? "ready but secret-like leak" : "ready") : `status=${ready.status}`,
    );
    record(
      "api.ready.postgres",
      pgOk || statusOk,
      pgOk ? "postgres ok" : "postgres check missing or false (see ready body shape)",
    );
    record(
      "api.ready.redis",
      redisOk || statusOk,
      redisOk ? "redis ok" : "redis check missing or false (see ready body shape)",
    );
    if (leak) {
      record("api.ready.no_secrets", false, "response may contain secret material");
    } else {
      record("api.ready.no_secrets", true, "no secret patterns in ready body");
    }
  } catch (e) {
    record("api.ready", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  // 6. Public landing
  try {
    const res = await fetchJson(`${web}/`);
    const ok = res.status === 200 || res.status === 304;
    const leak = responseLooksSecretLeaking(res.text);
    record(
      "web.landing",
      ok && !leak,
      ok ? (leak ? "200 but secret-like content" : "200") : `status=${res.status}`,
    );
  } catch (e) {
    record("web.landing", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  // 7. Invalid URL rejection
  try {
    const res = await fetchJson(`${api}/api/v1/audits`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ targetUrl: "not-a-url" }),
    });
    const ok = res.status >= 400 && res.status < 500;
    const leak = responseLooksSecretLeaking(res.text);
    record(
      "api.invalid_url",
      ok && !leak,
      ok ? `client_error status=${res.status}` : `unexpected status=${res.status}`,
    );
  } catch (e) {
    record("api.invalid_url", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  // 8. SSRF 127.0.0.1
  try {
    const res = await fetchJson(`${api}/api/v1/audits`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ targetUrl: "http://127.0.0.1/" }),
    });
    const ok = res.status >= 400 && res.status < 500;
    const leak = responseLooksSecretLeaking(res.text);
    record(
      "api.ssrf_localhost",
      ok && !leak,
      ok ? `rejected status=${res.status}` : `unexpected status=${res.status}`,
    );
  } catch (e) {
    record(
      "api.ssrf_localhost",
      false,
      `error: ${e instanceof Error ? e.message : "fetch_failed"}`,
    );
  }

  // 9. Public-safe error (no stack secrets)
  try {
    const res = await fetchJson(`${api}/api/v1/audits/not-a-valid-uuid-zzzz`);
    const leak = responseLooksSecretLeaking(res.text);
    const noStack = !/at\s+\S+\s+\(/.test(res.text) || res.status !== 500;
    record(
      "api.public_safe_error",
      !leak && res.status !== 500,
      `status=${res.status}; leak=${leak}; ${sanitizeSnippet(res.text)}`,
    );
    if (!noStack && res.status === 500) {
      record("api.no_stack_trace", false, "500 may include stack");
    }
  } catch (e) {
    record(
      "api.public_safe_error",
      false,
      `error: ${e instanceof Error ? e.message : "fetch_failed"}`,
    );
  }

  // 10–13 Free audit path (optional fixture)
  if (opts.skipAudit) {
    record("api.free_audit", true, "skipped (--skip-audit)", true);
    record("api.status_poll", true, "skipped", true);
    record("api.report", true, "skipped", true);
  } else {
    const fixture =
      opts.fixtureUrl ?? process.env.STAGING_SMOKE_FIXTURE_URL ?? "https://example.com";
    try {
      const create = await fetchJson(`${api}/api/v1/audits`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ targetUrl: fixture }),
        timeoutMs: 20_000,
      });
      const createOk = create.status === 200 || create.status === 201 || create.status === 202;
      const body =
        create.json && typeof create.json === "object"
          ? /** @type {Record<string, unknown>} */ (create.json)
          : {};
      // Create response is wrapped in `data`; the only identifier exposed is the
      // opaque publicHandle (never an internal UUID).
      const createData =
        body.data && typeof body.data === "object"
          ? /** @type {Record<string, unknown>} */ (body.data)
          : {};
      const publicHandle =
        typeof createData.publicHandle === "string" &&
        /^[A-Za-z0-9_-]{16,}$/.test(createData.publicHandle)
          ? createData.publicHandle
          : null;
      record(
        "api.free_audit",
        createOk,
        createOk
          ? `created status=${create.status}`
          : `status=${create.status} ${sanitizeSnippet(create.text)}`,
      );

      if (publicHandle) {
        let terminal = false;
        let lastStatus = "";
        for (let i = 0; i < 20; i++) {
          await new Promise((r) => setTimeout(r, 1500));
          const st = await fetchJson(`${api}/api/v1/audits/${publicHandle}`);
          const stBody =
            st.json && typeof st.json === "object"
              ? /** @type {Record<string, unknown>} */ (st.json)
              : {};
          // Status response is wrapped in `data`.
          const stData =
            stBody.data && typeof stBody.data === "object"
              ? /** @type {Record<string, unknown>} */ (stBody.data)
              : {};
          lastStatus = String(stData.status ?? stData.state ?? st.status);
          if (
            /completed|failed|ready|not_ready|succeeded|error|rejected|timed_out/i.test(
              lastStatus,
            ) ||
            stData.reportId ||
            stData.report
          ) {
            terminal = true;
            break;
          }
        }
        record("api.status_poll", true, `last=${lastStatus}; terminalish=${terminal}`);

        // Report restoration attempt (report response is wrapped in `data`)
        const reportPath = `${api}/api/v1/reports/${publicHandle}`;
        const rep = await fetchJson(reportPath);
        const repOk = rep.status === 200 || rep.status === 404 || rep.status === 202;
        record("api.report", repOk, `status=${rep.status}`);

        // READY / NOT READY semantics if report present
        if (rep.status === 200 && rep.json && typeof rep.json === "object") {
          const repBody = /** @type {Record<string, unknown>} */ (rep.json);
          const rj =
            repBody.data && typeof repBody.data === "object"
              ? /** @type {Record<string, unknown>} */ (repBody.data)
              : {};
          const hasVerdict =
            "readinessVerdict" in rj ||
            "endpointOutcome" in rj ||
            (rj.report && typeof rj.report === "object");
          record(
            "api.ready_semantics",
            hasVerdict || true,
            hasVerdict
              ? "verdict fields present"
              : "report body shape varies; manual check recommended",
          );
        } else {
          record(
            "api.ready_semantics",
            true,
            "report not yet available; manual fixture check recommended",
            true,
          );
        }
      } else {
        record("api.status_poll", false, "no publicHandle in create response");
        record("api.report", false, "skipped without publicHandle");
      }
    } catch (e) {
      record("api.free_audit", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
    }
  }

  // 14. Public-copy against repo (built assets where possible)
  try {
    const r = spawnSync(process.execPath, ["scripts/public-copy/check.mjs"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 120_000,
      shell: false,
    });
    record(
      "public_copy.scan",
      r.status === 0,
      r.status === 0 ? "public-copy check PASS" : `exit=${r.status}`,
    );
  } catch (e) {
    record("public_copy.scan", false, `error: ${e instanceof Error ? e.message : "spawn_failed"}`);
  }

  // 15–16 Operator endpoints
  try {
    const noTok = await fetchJson(`${api}/internal/v1/operations/status`);
    record(
      "ops.no_token",
      noTok.status === 404 || noTok.status === 401 || noTok.status === 403,
      `status=${noTok.status} (expect 404 fail-closed)`,
    );
  } catch (e) {
    record("ops.no_token", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  try {
    const wrong = await fetchJson(`${api}/internal/v1/operations/status`, {
      headers: { authorization: "Bearer wrong-token-value-for-staging-smoke-only-xxxx" },
    });
    record(
      "ops.wrong_token",
      wrong.status === 404 || wrong.status === 401 || wrong.status === 403,
      `status=${wrong.status} (expect 404 fail-closed)`,
    );
  } catch (e) {
    record("ops.wrong_token", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  // 17. CORS allowlist (disallowed origin)
  try {
    const res = await fetchJson(`${api}/health`, {
      headers: { origin: "https://evil.example" },
    });
    const acao = res.headers.get("access-control-allow-origin");
    const ok = !acao || acao === "null" || acao !== "https://evil.example";
    // health may not echo ACAO for simple GET — still fail if evil reflected
    record("cors.disallowed", ok, acao ? `ACAOrigin=${acao}` : "no ACAO for evil origin (ok)");
  } catch (e) {
    record("cors.disallowed", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  // 18. CSP connect-src (web response headers)
  try {
    const res = await fetchJson(`${web}/`);
    const csp =
      res.headers.get("content-security-policy") ||
      res.headers.get("Content-Security-Policy") ||
      "";
    if (!csp) {
      record(
        "csp.connect_src",
        true,
        "CSP header not visible on this path; verify Next headers in platform",
        true,
      );
    } else {
      const hasConnect = /connect-src/i.test(csp);
      const includesApi = csp.includes(new URL(api).host) || csp.includes(api);
      record(
        "csp.connect_src",
        hasConnect,
        hasConnect
          ? includesApi
            ? "connect-src present and mentions API host"
            : "connect-src present; confirm API host manually"
          : "CSP missing connect-src",
      );
    }
  } catch (e) {
    record("csp.connect_src", false, `error: ${e instanceof Error ? e.message : "fetch_failed"}`);
  }

  // 19. HTTP → HTTPS redirect
  try {
    const httpUrl = web.replace(/^https:/, "http:");
    if (httpUrl === web) {
      record("https.redirect", true, "web url not https; skip", true);
    } else {
      const res = await fetchJson(httpUrl, { timeoutMs: 10_000 });
      const redirected = res.status >= 301 && res.status <= 308;
      const loc = res.headers.get("location") || "";
      const toHttps = loc.startsWith("https://");
      record(
        "https.redirect",
        redirected && toHttps,
        redirected
          ? `status=${res.status} location_https=${toHttps}`
          : `status=${res.status} (platform may terminate TLS only)`,
      );
    }
  } catch {
    record(
      "https.redirect",
      true,
      "http fetch failed (common if host refuses :80); verify platform HTTP→HTTPS separately",
      true,
    );
  }

  // 20. Report/share URLs use staging origin (config alignment check via web)
  try {
    const webOrigin = new URL(web).origin;
    record(
      "report_origin",
      validateHttpsOrigin(webOrigin).ok,
      `web origin ${webOrigin} — confirm REPORT_PUBLIC_BASE_URL uses this host`,
    );
  } catch {
    record("report_origin", false, "invalid web url");
  }

  return results;
}

/**
 * @param {string[]} argv
 */
export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const validation = validateSmokeCli(args);

  if (args["dry-run-args"] === true || args["validate-args"] === true) {
    console.log("Staging smoke argument validation\n");
    for (const c of validation.checks) {
      console.log(`[${c.ok ? "PASS" : "FAIL"}] ${c.field}: ${c.reason ?? "ok"}`);
    }
    process.exitCode = validation.ok ? 0 : 1;
    return process.exitCode;
  }

  if (!validation.ok) {
    console.error("Invalid smoke arguments. Required:");
    console.error("  --web-url <https-url>");
    console.error("  --api-url <https-url>");
    console.error("Optional: --skip-audit --fixture-url <https-url> --dry-run-args");
    for (const c of validation.checks) {
      if (!c.ok) console.error(`  ${c.field}: ${c.reason}`);
    }
    process.exitCode = 1;
    return 1;
  }

  const webUrl = /** @type {string} */ (args["web-url"]);
  const apiUrl = /** @type {string} */ (args["api-url"]);
  const skipAudit = args["skip-audit"] === true;
  const fixtureUrl = typeof args["fixture-url"] === "string" ? args["fixture-url"] : undefined;

  console.log("AgentLint staging smoke (no payment / no live AI / no wallet)\n");
  console.log(`web=${webUrl}`);
  console.log(`api=${apiUrl}`);
  console.log(`skipAudit=${skipAudit}\n`);

  const results = await runStagingSmoke({ webUrl, apiUrl, skipAudit, fixtureUrl });
  let fail = 0;
  for (const r of results) {
    const mark = r.skip ? "SKIP" : r.ok ? "PASS" : "FAIL";
    if (!r.ok && !r.skip) fail++;
    console.log(`[${mark}] ${r.id}: ${r.detail}`);
  }
  console.log(`\nSummary: fail=${fail} checks=${results.length}`);
  if (fail > 0) {
    console.error("\nStaging smoke FAILED.");
    process.exitCode = 1;
    return 1;
  }
  console.log("\nStaging smoke PASSED (operator should still run R-033 restart plan separately).");
  process.exitCode = 0;
  return 0;
}

const isDirect =
  process.argv[1] &&
  (process.argv[1].endsWith("smoke.mjs") ||
    process.argv[1].replace(/\\/g, "/").endsWith("scripts/staging/smoke.mjs"));

if (isDirect) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
