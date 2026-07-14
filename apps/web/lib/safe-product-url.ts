/**
 * Server-authoritative product navigation helpers.
 * Only same-origin relative product paths are accepted — never arbitrary redirects.
 */

/** Opaque public handle: base64url-ish, >= 16 chars (matches backend generatePublicHandle). */
export const PUBLIC_HANDLE_RE = /^[A-Za-z0-9_-]{16,128}$/;

/** Internal UUID must never be used as a public handle. */
export const INTERNAL_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Payment requirement ids are not audit handles. */
export const REQUIREMENT_ID_RE = /^req_[A-Za-z0-9_-]+$/;

export function isValidPublicHandle(value: string | null | undefined): value is string {
  if (typeof value !== "string") return false;
  if (!PUBLIC_HANDLE_RE.test(value)) return false;
  if (INTERNAL_UUID_RE.test(value)) return false;
  if (REQUIREMENT_ID_RE.test(value)) return false;
  return true;
}

/**
 * Accept product paths only:
 *   /audits/<handle>  or  /reports/<handle>
 * Absolute URLs are reduced to pathname when the path is a product path
 * (host is ignored — never used as an open redirect). Protocol-relative,
 * credentials, query, fragment, and traversal are rejected.
 */
export function parseSafeProductRelativeUrl(
  raw: string | null | undefined,
  expected: "audit" | "report" | "either" = "either",
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("//")) return null;
  if (trimmed.includes("\\") || trimmed.includes("..")) return null;

  let pathname: string;
  try {
    if (trimmed.startsWith("/")) {
      if (trimmed.includes("://")) return null;
      const u = new URL(trimmed, "http://agentlint.local");
      if (u.username || u.password || u.search || u.hash) return null;
      pathname = u.pathname;
    } else if (/^https?:\/\//i.test(trimmed)) {
      // Absolute only accepted to extract product path — host is discarded.
      const u = new URL(trimmed);
      if (u.username || u.password || u.search || u.hash) return null;
      pathname = u.pathname;
    } else {
      return null;
    }
  } catch {
    return null;
  }

  const auditMatch = pathname.match(/^\/audits\/([A-Za-z0-9_-]{16,128})$/);
  const reportMatch = pathname.match(/^\/reports\/([A-Za-z0-9_-]{16,128})$/);

  if (auditMatch && (expected === "audit" || expected === "either")) {
    const handle = auditMatch[1]!;
    if (!isValidPublicHandle(handle)) return null;
    return `/audits/${handle}`;
  }
  if (reportMatch && (expected === "report" || expected === "either")) {
    const handle = reportMatch[1]!;
    if (!isValidPublicHandle(handle)) return null;
    return `/reports/${handle}`;
  }
  return null;
}

/**
 * Prefer server-provided statusUrl/reportUrl; fall back only when handle is valid.
 * Never invent absolute URLs or use requirementId/UUID.
 */
export function resolveNavigationTarget(params: {
  navigateTo: "audit" | "report" | null;
  statusUrl?: string | null;
  reportUrl?: string | null;
  publicHandle?: string | null;
}): string | null {
  if (params.navigateTo === "report") {
    const fromServer = parseSafeProductRelativeUrl(params.reportUrl, "report");
    if (fromServer) return fromServer;
    if (isValidPublicHandle(params.publicHandle)) {
      return `/reports/${params.publicHandle}`;
    }
    return null;
  }
  if (params.navigateTo === "audit") {
    const fromServer = parseSafeProductRelativeUrl(params.statusUrl, "audit");
    if (fromServer) return fromServer;
    if (isValidPublicHandle(params.publicHandle)) {
      return `/audits/${params.publicHandle}`;
    }
    return null;
  }
  return null;
}
