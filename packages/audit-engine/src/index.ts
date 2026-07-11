/**
 * Audit engine package shell (Phase 1).
 *
 * This package intentionally contains no scanner, SSRF guard, scoring, or
 * network client. Those capabilities are implemented in later phases.
 */

export const AUDIT_ENGINE_PACKAGE = "@agentlint/audit-engine" as const;

export type AuditEngineShellStatus = {
  packageName: typeof AUDIT_ENGINE_PACKAGE;
  phase: 1;
  implemented: false;
  message: string;
};

export function getAuditEngineShellStatus(): AuditEngineShellStatus {
  return {
    packageName: AUDIT_ENGINE_PACKAGE,
    phase: 1,
    implemented: false,
    message:
      "Audit engine shell only. Target safety, deterministic checks, and scoring are not implemented yet.",
  };
}
