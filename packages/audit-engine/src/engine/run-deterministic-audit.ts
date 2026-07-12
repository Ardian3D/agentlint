import type { DatabaseClient } from "@agentlint/database";
import { AuditOrchestrator, type AuditOrchestratorDeps } from "./audit-orchestrator.js";
import type { DeterministicAuditRequest, DeterministicAuditResult } from "./audit-result.js";

export type RunDeterministicAuditDeps = {
  db: DatabaseClient;
  hashSecret: string;
  now?: () => Date;
};

/**
 * Public entry for running a Phase 4 deterministic audit.
 * Live sampling always goes through createSafeHttpClient inside the orchestrator
 * (unless fixtureName is set for offline fixture mode).
 */
export async function runDeterministicAudit(
  request: DeterministicAuditRequest,
  deps: RunDeterministicAuditDeps,
): Promise<DeterministicAuditResult> {
  const orchestrator = new AuditOrchestrator({
    db: deps.db,
    hashSecret: deps.hashSecret,
    now: deps.now,
  } satisfies AuditOrchestratorDeps);
  return orchestrator.run(request);
}
