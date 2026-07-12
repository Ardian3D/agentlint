/**
 * TEST-ONLY orchestrator factory with injectable sample executor.
 * Not included in production tsc build (tsconfig exclude src/**\/testing/**).
 * Not re-exported from package root.
 */
import type { DatabaseClient } from "@agentlint/database";
import {
  createOrchestratorWithInternalHooks,
  type AuditOrchestratorDeps,
  type AuditOrchestratorInternalHooks,
  type AuditOrchestrator,
} from "../engine/audit-orchestrator.js";
import type { SampleExecutor, SampleResult } from "../sampling/execute-sample.js";

export type TestOrchestratorDeps = AuditOrchestratorDeps & {
  sampleExecutor?: SampleExecutor;
  fixtureSamples?: SampleResult[];
  fixtureMode?: boolean;
};

export function createAuditOrchestratorForTests(deps: TestOrchestratorDeps): AuditOrchestrator {
  const { sampleExecutor, fixtureSamples, fixtureMode, db, hashSecret, now } = deps;
  const hooks: AuditOrchestratorInternalHooks = {
    sampleExecutor,
    fixtureSamples,
    fixtureMode: fixtureMode ?? Boolean(fixtureSamples),
  };
  return createOrchestratorWithInternalHooks({ db, hashSecret, now }, hooks);
}

export type { DatabaseClient };
