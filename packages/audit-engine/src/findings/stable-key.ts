/**
 * Stable finding key for re-audit comparison.
 * Format: <check-id>:<normalized-evidence-key>
 * Never use random UUIDs.
 */
export function buildStableFindingKey(checkId: string, evidenceKey: string): string {
  const normalized = evidenceKey
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
  const key = `${checkId}:${normalized || "default"}`;
  return key.slice(0, 128);
}
