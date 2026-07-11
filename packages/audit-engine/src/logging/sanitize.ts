const SENSITIVE_QUERY_KEYS = [
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "apikey",
  "key",
  "password",
  "secret",
  "authorization",
  "auth",
  "session",
  "jwt",
];

/**
 * Redact sensitive query parameters for logs/metadata.
 */
export function sanitizeUrlForLog(url: string): string {
  try {
    const parsed = new URL(url);
    // Drop userinfo if present
    parsed.username = "";
    parsed.password = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.some((s) => key.toLowerCase().includes(s))) {
        parsed.searchParams.set(key, "[redacted]");
      }
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    return "[invalid-url]";
  }
}

export function sanitizeHeaderValue(name: string, value: string): string {
  const lower = name.toLowerCase();
  if (
    lower === "authorization" ||
    lower === "cookie" ||
    lower === "set-cookie" ||
    lower === "proxy-authorization" ||
    lower.includes("api-key") ||
    lower.includes("token")
  ) {
    return "[redacted]";
  }
  return value.length > 200 ? `${value.slice(0, 200)}…` : value;
}

export type SafeGuardLogMeta = {
  requestId?: string;
  hostname?: string;
  ok: boolean;
  code?: string;
  redirectCount?: number;
  responseBytes?: number;
  durationMs?: number;
};

export function buildSafeGuardLogMeta(meta: SafeGuardLogMeta): Record<string, unknown> {
  return {
    ...(meta.requestId ? { requestId: meta.requestId } : {}),
    ...(meta.hostname ? { hostname: meta.hostname } : {}),
    ok: meta.ok,
    ...(meta.code ? { code: meta.code } : {}),
    ...(meta.redirectCount !== undefined ? { redirectCount: meta.redirectCount } : {}),
    ...(meta.responseBytes !== undefined ? { responseBytes: meta.responseBytes } : {}),
    ...(meta.durationMs !== undefined ? { durationMs: meta.durationMs } : {}),
  };
}
