/**
 * @agentlint/audit-engine
 *
 * Phase 4: Deterministic Audit Engine + Phase 3 Target Safety / Safe HTTP.
 * Fixture runners and test factories are NOT exported from this root.
 */

export const AUDIT_ENGINE_PACKAGE = "@agentlint/audit-engine" as const;
export const AUDIT_ENGINE_PHASE = 4 as const;

export type AuditEngineStatus = {
  packageName: typeof AUDIT_ENGINE_PACKAGE;
  phase: typeof AUDIT_ENGINE_PHASE;
  targetSafetyGuard: true;
  safeHttpClient: true;
  deterministicChecks: true;
  scoring: true;
  message: string;
};

export function getAuditEngineStatus(): AuditEngineStatus {
  return {
    packageName: AUDIT_ENGINE_PACKAGE,
    phase: AUDIT_ENGINE_PHASE,
    targetSafetyGuard: true,
    safeHttpClient: true,
    deterministicChecks: true,
    scoring: true,
    message:
      "Target Safety Guard, Safe HTTP client, deterministic checks, and scoring are available. AI enrichment and public audit routes are not implemented yet.",
  };
}

/** @deprecated Use getAuditEngineStatus. Kept for Phase 1 callers. */
export function getAuditEngineShellStatus(): {
  packageName: typeof AUDIT_ENGINE_PACKAGE;
  phase: number;
  implemented: boolean;
  message: string;
} {
  const s = getAuditEngineStatus();
  return {
    packageName: s.packageName,
    phase: s.phase,
    implemented: true,
    message: s.message,
  };
}

export * from "./target-guard/index.js";
export * from "./safe-http/index.js";
export {
  assertOpenApiRefAllowed,
  assertOpenApiDocumentRefsSafe,
} from "./openapi/external-ref-policy.js";
export {
  sanitizeUrlForLog,
  sanitizeHeaderValue,
  buildSafeGuardLogMeta,
} from "./logging/sanitize.js";

export { ENGINE_VERSION, SCORE_VERSION, MAX_SAMPLE_REQUESTS } from "./engine/versions.js";
export { runDeterministicAudit } from "./engine/run-deterministic-audit.js";
export { AuditOrchestrator, type AuditOrchestratorDeps } from "./engine/audit-orchestrator.js";
export type {
  DeterministicAuditRequest,
  DeterministicAuditResult,
  AuditRunMetadata,
} from "./engine/audit-result.js";
export {
  deterministicAuditRequestSchema,
  deterministicAuditResultSchema,
  parseProductionAuditRequest,
} from "./engine/audit-result.js";
export { scoreAudit } from "./scoring/scoring-engine.js";
export { gradeFromScore } from "./scoring/grade.js";
export {
  listDeterministicChecks,
  listDeterministicCheckIds,
  getCheckById,
} from "./checks/index.js";
export type {
  DeterministicCheckDefinition,
  AuditCheckContext,
  CheckResult,
} from "./checks/types.js";
export { buildFinding } from "./findings/finding-builder.js";
export { buildStableFindingKey } from "./findings/stable-key.js";
export { FINDING_CATALOG } from "./findings/catalog.js";
export { buildReportSnapshot } from "./report/build-report-snapshot.js";
export { toPersistedDisplayUrl } from "./engine/url-privacy.js";

// Intentionally NOT exported from this root:
// fixture runners, offline sample loaders, and test-only orchestrator factories.
// Production callers use runDeterministicAudit + AuditOrchestrator.create only.
