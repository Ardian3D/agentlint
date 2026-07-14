/**
 * SSR-visible audit mode helpers.
 * URL search param is the first-render source of truth — not sessionStorage.
 */

import type { AuditMode } from "./audit-form-values";

export function parseAuditModeParam(raw: string | string[] | undefined | null): AuditMode {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "paid") return "paid";
  // Absent or invalid → deterministic free default.
  return "free";
}

export function auditModeQuery(mode: AuditMode): string {
  return mode === "paid" ? "mode=paid" : "mode=free";
}
