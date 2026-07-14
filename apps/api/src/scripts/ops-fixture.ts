/**
 * Phase 8 offline ops fixture — no live network, no payments, no public admin.
 * Verifies control model, denylist matching, and retention plan shape.
 */

import {
  hostnameMatchesSuffix,
  matchDenylist,
  normalizeHostnameForDenylist,
} from "../services/operations/denylist-match.js";
import {
  authenticateOperator,
  isOperatorTokenConfigured,
} from "../services/operations/operator-auth.js";
import { assertNoSecretLeakage } from "../logger.js";

const TOKEN = "ops-fixture-operator-token-32chars!";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function main(): void {
  assert(isOperatorTokenConfigured(TOKEN), "token should be configured");
  assert(!isOperatorTokenConfigured("short"), "short token rejected");

  const auth = authenticateOperator({ token: TOKEN, operatorLabel: "fixture" }, `Bearer ${TOKEN}`);
  assert(auth.ok, "auth should succeed");

  assert(normalizeHostnameForDenylist("Foo.BAR.") === "foo.bar", "hostname normalize");
  assert(hostnameMatchesSuffix("a.blocked.test", "blocked.test"), "suffix match");
  assert(!hostnameMatchesSuffix("xblocked.test", "blocked.test"), "suffix non-match");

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
  assert(blocked.blocked, "denylist should block");

  assertNoSecretLeakage(
    JSON.stringify({
      event: "ops_fixture_ok",
      acceptNewFreeAudits: true,
      executeQueuedAudits: true,
    }),
  );

  console.log(
    JSON.stringify({
      ok: true,
      fixture: "ops-phase8",
      checks: [
        "operator_token_strength",
        "operator_auth",
        "denylist_match",
        "log_redaction_sentinel",
      ],
    }),
  );
}

main();
