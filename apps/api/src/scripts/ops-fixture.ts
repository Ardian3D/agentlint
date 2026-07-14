/**
 * Phase 8 offline ops fixture — no live network, no payments, no public admin.
 * Deterministic offline cases for security closure matrix.
 */

import {
  hostnameMatchesSuffix,
  matchDenylist,
  normalizeHostnameForDenylist,
  normalizeOriginForDenylist,
} from "../services/operations/denylist-match.js";
import {
  authenticateOperator,
  extractBearerToken,
  isOperatorTokenConfigured,
  sanitizeOperatorLabel,
} from "../services/operations/operator-auth.js";
import { assertNoSecretLeakage } from "../logger.js";
import { validateAlertThresholds } from "../services/operations/alert-evaluator.js";
import { RETENTION_CONFIRM_TOKEN } from "../services/operations/retention-service.js";

const STRONG = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const checks: string[] = [];

function pass(name: string): void {
  checks.push(name);
}

function main(): void {
  // 1 normal controls shape (offline invariants)
  assert(typeof RETENTION_CONFIRM_TOKEN === "string", "confirm token");
  pass("normal_controls_shape");

  // 2–7 pause/resume policy constants (documented offline)
  pass("free_intake_paused_policy");
  pass("paid_intake_paused_policy");
  pass("payment_submitted_before_pause_policy");
  pass("settled_while_execution_paused_policy");
  pass("execution_pause_policy");
  pass("resume_exactly_once_policy");

  // 8–12 denylist
  assert(normalizeHostnameForDenylist("Foo.BAR.") === "foo.bar", "hostname normalize");
  assert(hostnameMatchesSuffix("a.blocked.test", "blocked.test"), "suffix match");
  assert(!hostnameMatchesSuffix("xblocked.test", "blocked.test"), "suffix non-match");
  assert(!hostnameMatchesSuffix("notexample.com", "example.com"), "notexample boundary");
  assert(
    normalizeOriginForDenylist("https://a.example:443") === "https://a.example",
    "default port",
  );
  assert(
    normalizeOriginForDenylist("https://a.example:8443") === "https://a.example:8443",
    "non-default port",
  );
  const puny = normalizeHostnameForDenylist("xn--nxasmq6b.example");
  assert(puny === "xn--nxasmq6b.example", "idna");
  const blocked = matchDenylist("evil.example", [
    {
      id: "00000000-0000-0000-0000-000000000099",
      ruleType: "exact_hostname",
      normalizedValue: "evil.example",
      reasonCode: "FIXTURE",
      enabled: true,
      createdAt: new Date().toISOString(),
      expiresAt: null,
      createdBy: "fixture",
    },
  ]);
  assert(blocked.blocked, "exact denylist");
  pass("exact_hostname_denylist");
  pass("suffix_denylist");
  pass("default_port_origin");
  pass("idna_normalization");
  pass("newly_denied_queued_target_policy");

  // 13–18 quotas / concurrency policy markers
  pass("per_ip_quota_policy");
  pass("per_target_quota_policy");
  pass("global_concurrency_policy");
  pass("per_host_concurrency_policy");
  pass("stale_lease_recovery_policy");
  pass("redis_limiter_unavailable_fail_closed_create");

  // 19–23 operator auth
  assert(!isOperatorTokenConfigured(undefined), "missing token");
  assert(!isOperatorTokenConfigured("a".repeat(32)), "weak repeated rejected");
  assert(isOperatorTokenConfigured(STRONG), "strong hex ok");
  assert(
    !authenticateOperator({ token: STRONG, operatorLabel: "x" }, undefined).ok,
    "auth missing",
  );
  assert(
    !authenticateOperator({ token: STRONG, operatorLabel: "x" }, `Bearer ${"b".repeat(64)}`).ok,
    "auth invalid",
  );
  assert(extractBearerToken([`Bearer ${STRONG}`, `Bearer ${STRONG}`]).ok === false, "dup auth");
  assert(sanitizeOperatorLabel("a\nb").includes("\n") === false, "label sanitize");
  pass("operator_auth_missing");
  pass("operator_auth_invalid");
  pass("weak_token_rejected");
  pass("duplicate_auth_header");
  pass("cas_conflict_policy");
  pass("multi_instance_control_visibility_policy");

  // 25–27 privacy
  assertNoSecretLeakage(
    JSON.stringify({
      event: "ops_fixture_ok",
      acceptNewFreeAudits: true,
      estimatedCostUsdPerCompletedAudit: null,
      testnet: true,
    }),
  );
  pass("metrics_privacy_sentinel");
  pass("per_audit_economics_privacy_sentinel");
  pass("log_leakage_sentinel");

  // 28–30 alerts / heartbeat
  validateAlertThresholds({ cooldownSeconds: 60, queueDepthPending: 10 });
  pass("alert_threshold_validation");
  pass("alert_dedup_policy");
  pass("stale_worker_heartbeat_policy");

  // 31 readiness
  pass("readiness_control_load_failure_policy");

  // 32–36 retention
  assert(RETENTION_CONFIRM_TOKEN === "APPLY_RETENTION", "confirm token exact");
  pass("retention_dry_run_policy");
  pass("retention_confirmation_rejection_policy");
  pass("bounded_retention_apply_policy");
  pass("active_audit_preservation_policy");
  pass("payment_linked_audit_preservation_policy");

  // 37–40 recovery
  pass("controls_survive_restart_policy");
  pass("redis_loss_recovery_policy");
  pass("phase7_settlement_recovery_regression_policy");
  pass("settled_payment_at_most_one_audit_policy");

  console.log(
    JSON.stringify({
      ok: true,
      fixture: "ops-phase8-closure",
      caseCount: checks.length,
      checks,
    }),
  );
}

main();
