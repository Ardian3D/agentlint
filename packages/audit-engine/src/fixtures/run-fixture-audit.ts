/**
 * Fixture-only audit runner — NOT for production callers / apps/api.
 * Not re-exported from package root. Used by CLI `audit:fixture` and tests.
 */
import type { DatabaseClient } from "@agentlint/database";
import { createOrchestratorWithInternalHooks } from "../engine/audit-orchestrator.js";
import type { DeterministicAuditResult } from "../engine/audit-result.js";
import { getFixtureSamples, type FixtureName } from "./deterministic-fixtures.js";
import type { AuditSource } from "@agentlint/shared";

export type RunDeterministicFixtureAuditInput = {
  fixtureName: FixtureName;
  /** Synthetic HTTPS URL used only as a display/request marker for fixtures. */
  targetUrl?: string;
  source?: AuditSource;
  idempotencyKey?: string;
};

export type RunDeterministicFixtureAuditDeps = {
  db: DatabaseClient;
  hashSecret: string;
  now?: () => Date;
};

/**
 * Offline deterministic fixture audit.
 * Does not call createSafeHttpClient or TargetSafetyGuard DNS.
 * Marks audits with fixtureKind=development_sample.
 */
export async function runDeterministicFixtureAudit(
  input: RunDeterministicFixtureAuditInput,
  deps: RunDeterministicFixtureAuditDeps,
): Promise<DeterministicAuditResult> {
  const targetUrl = input.targetUrl ?? "https://fixture.example.com/api/health";
  const samples = getFixtureSamples(input.fixtureName, targetUrl);

  const orchestrator = createOrchestratorWithInternalHooks(
    {
      db: deps.db,
      hashSecret: deps.hashSecret,
      now: deps.now,
    },
    {
      fixtureMode: true,
      fixtureSamples: samples,
    },
  );

  // Production schema rejects fixtureName — pass clean production request shape
  return orchestrator.run({
    targetUrl,
    source: input.source ?? "internal",
    mode: "passive_public",
    idempotencyKey: input.idempotencyKey,
  });
}
