import { canTransitionAuditStatus, type AuditStatus } from "@agentlint/shared";

/** Re-export Phase 2 state machine for orchestrator use. */
export { canTransitionAuditStatus };

export function assertCanTransition(from: AuditStatus, to: AuditStatus): void {
  if (!canTransitionAuditStatus(from, to)) {
    throw new Error(`Invalid audit status transition: ${from} → ${to}`);
  }
}
