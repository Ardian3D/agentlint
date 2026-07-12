import type { DatabaseClient } from "@agentlint/database";
import { AuditOrchestrator, type AuditOrchestratorDeps } from "./audit-orchestrator.js";
import type { DeterministicAuditRequest, DeterministicAuditResult } from "./audit-result.js";

export type RunDeterministicAuditDeps = {
  db: DatabaseClient;
  hashSecret: string;
  now?: () => Date;
};

/**
 * Production entry for Phase 4 deterministic audits.
 * Always uses createSafeHttpClient — no fixtureName, no SampleExecutor injection.
 */
export async function runDeterministicAudit(
  request: DeterministicAuditRequest,
  deps: RunDeterministicAuditDeps,
): Promise<DeterministicAuditResult> {
  const orchestrator = AuditOrchestrator.create({
    db: deps.db,
    hashSecret: deps.hashSecret,
    now: deps.now,
  } satisfies AuditOrchestratorDeps);
  return orchestrator.run(request);
}
