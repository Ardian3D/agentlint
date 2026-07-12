/**
 * Split request URL (memory-only for outbound) vs persisted/display URL (no sensitive query).
 */

const SENSITIVE_QUERY_KEYS = new Set([
  "api_key",
  "apikey",
  "token",
  "access_token",
  "refresh_token",
  "key",
  "secret",
  "signature",
  "auth",
  "authorization",
  "password",
  "passwd",
  "pwd",
  "session",
  "sessionid",
  "sid",
  "code",
  "client_secret",
  "private_key",
]);

/**
 * URL safe for DB target row, input_snapshot, and report display.
 * MVP policy: strip query string and fragment entirely.
 */
export function toPersistedDisplayUrl(requestUrl: string): string {
  try {
    const u = new URL(requestUrl);
    u.username = "";
    u.password = "";
    u.search = "";
    u.hash = "";
    // Normalize without trailing default path noise beyond pathname
    return `${u.protocol}//${u.host}${u.pathname || "/"}`;
  } catch {
    // Fallback: strip query/hash manually
    return requestUrl.split("#")[0]?.split("?")[0] ?? requestUrl;
  }
}

/** True if any query key looks sensitive (for tests / assertions). */
export function urlContainsSensitiveQuery(requestUrl: string): boolean {
  try {
    const u = new URL(requestUrl);
    for (const key of u.searchParams.keys()) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) return true;
    }
    return false;
  } catch {
    return /[?&](api_key|token|secret|password)=/i.test(requestUrl);
  }
}

/** Canonical form for fingerprint hashing (includes query for idempotency identity). */
export function canonicalRequestUrlForFingerprint(requestUrl: string): string {
  try {
    const u = new URL(requestUrl);
    u.username = "";
    u.password = "";
    u.hash = "";
    // Keep search for fingerprint but never persist it
    return u.href;
  } catch {
    return requestUrl.split("#")[0] ?? requestUrl;
  }
}
