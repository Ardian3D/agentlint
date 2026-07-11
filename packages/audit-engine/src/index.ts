/**
 * @agentlint/audit-engine
 *
 * Phase 3: Target Safety Guard + Safe HTTP foundation.
 * Deterministic checks and scoring arrive in Phase 4.
 */

export const AUDIT_ENGINE_PACKAGE = "@agentlint/audit-engine" as const;
export const AUDIT_ENGINE_PHASE = 3 as const;

export type AuditEngineStatus = {
  packageName: typeof AUDIT_ENGINE_PACKAGE;
  phase: typeof AUDIT_ENGINE_PHASE;
  targetSafetyGuard: true;
  safeHttpClient: true;
  deterministicChecks: false;
  scoring: false;
  message: string;
};

export function getAuditEngineStatus(): AuditEngineStatus {
  return {
    packageName: AUDIT_ENGINE_PACKAGE,
    phase: AUDIT_ENGINE_PHASE,
    targetSafetyGuard: true,
    safeHttpClient: true,
    deterministicChecks: false,
    scoring: false,
    message:
      "Target Safety Guard and Safe HTTP client are available. Deterministic checks and scoring are not implemented yet (Phase 4).",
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
