import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";

/** Headers safe to retain on SafeHttpResponse for Phase 4 technical use. */
export const SAFE_RESPONSE_HEADER_ALLOWLIST = Object.freeze([
  "content-type",
  "content-length",
  "cache-control",
  "etag",
  "last-modified",
  "date",
  "server",
  "x-request-id",
  "www-authenticate", // presence only; value may be sanitized
  "location", // sanitized
] as const);

const ALWAYS_DROP = new Set([
  "set-cookie",
  "set-cookie2",
  "proxy-authenticate",
  "proxy-authorization",
  "authorization",
  "cookie",
]);

/**
 * Filter response headers for internal SafeHttpResponse.
 * Drops cookies and other sensitive headers; sanitizes Location.
 */
export function filterSafeResponseHeaders(
  headers: Record<string, string | string[] | undefined>,
  options: { includeLocation?: boolean } = {},
): Record<string, string | string[] | undefined> {
  const includeLocation = options.includeLocation !== false;
  const out: Record<string, string | string[] | undefined> = {};

  for (const [rawName, value] of Object.entries(headers)) {
    const name = rawName.toLowerCase();
    if (ALWAYS_DROP.has(name)) continue;
    if (!(SAFE_RESPONSE_HEADER_ALLOWLIST as readonly string[]).includes(name)) {
      // Drop unknown headers from public-facing response object
      continue;
    }
    if (name === "location") {
      if (!includeLocation || value == null) continue;
      const raw = Array.isArray(value) ? value[0] : value;
      out.location = raw ? sanitizeRedirectLocationHeader(raw) : undefined;
      continue;
    }
    if (name === "www-authenticate") {
      // Keep presence indicator only — do not leak challenge details
      out["www-authenticate"] = "[present]";
      continue;
    }
    out[name] = value;
  }
  return out;
}

/** Sanitize Location for metadata / response DTO (no credentials, query stripped). */
export function sanitizeRedirectLocationHeader(location: string): string {
  try {
    // Absolute URL
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(location.trim())) {
      const u = new URL(location.trim());
      u.username = "";
      u.password = "";
      u.search = "";
      u.hash = "";
      return `${u.protocol}//${u.host}${u.pathname}`;
    }
    // Relative — keep path only
    const pathOnly = location.trim().split("?")[0]?.split("#")[0] ?? "/";
    return pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  } catch {
    return "[invalid-location]";
  }
}

/**
 * Compression policy A: reject non-identity Content-Encoding.
 */
export function assertIdentityContentEncoding(
  headers: Record<string, string | string[] | undefined>,
): void {
  const raw = headers["content-encoding"] ?? headers["Content-Encoding"];
  if (raw == null) return;
  const value = (Array.isArray(raw) ? raw.join(",") : raw).toLowerCase().trim();
  if (!value || value === "identity") return;
  throw new TargetSafetyError(
    TargetSafetyErrorCode.TARGET_CONTENT_ENCODING_NOT_ALLOWED,
    "Compressed Content-Encoding is not allowed; Phase 3 uses Accept-Encoding: identity only",
    { contentEncoding: value.slice(0, 32) },
  );
}

export function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  const key = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === key) {
      if (Array.isArray(v)) return v[0] ?? null;
      return v ?? null;
    }
  }
  return null;
}
