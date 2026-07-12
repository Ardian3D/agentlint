import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import type { NormalizedTarget } from "./types.js";

/**
 * Resolve a Location header against the current request URL.
 * Relative redirects are supported; absolute must re-enter the guard.
 */
export function resolveRedirectLocation(currentHref: string, locationHeader: string): string {
  const location = locationHeader.trim();
  if (!location) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_REDIRECT_BLOCKED,
      "Empty redirect Location header",
    );
  }

  try {
    return new URL(location, currentHref).href;
  } catch {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_REDIRECT_BLOCKED,
      "Invalid redirect Location header",
    );
  }
}

export function assertRedirectBudget(
  hopCount: number,
  maxRedirects: number,
  seen: Set<string>,
  nextHref: string,
): void {
  if (hopCount >= maxRedirects) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_REDIRECT_LIMIT,
      `Redirect limit of ${maxRedirects} exceeded`,
      { maxRedirects },
    );
  }
  const key = nextHref.split("#")[0] ?? nextHref;
  if (seen.has(key)) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_REDIRECT_LOOP,
      "Redirect loop detected",
    );
  }
}

/** Sanitize redirect hop for metadata (no credentials, no query, no fragment). */
export function sanitizeRedirectUrlForMeta(target: NormalizedTarget): string {
  const defaultPort =
    (target.protocol === "https:" && target.port === 443) ||
    (target.protocol === "http:" && target.port === 80);
  const host = target.hostnameAscii.includes(":")
    ? `[${target.hostnameAscii}]`
    : target.hostnameAscii;
  const hostPort = defaultPort ? host : `${host}:${target.port}`;
  return `${target.protocol}//${hostPort}${target.pathname}`;
}

/**
 * Build sanitized redirect "to" metadata without ever storing raw nextUrl.
 * On parse failure returns a safe placeholder (never credentials/query/fragments).
 */
export function sanitizeRedirectTargetMeta(
  nextHref: string,
  options: { allowedPorts: readonly number[]; allowIpLiterals: boolean },
  parse: (
    url: string,
    opts: { allowedPorts: readonly number[]; allowIpLiterals: boolean },
  ) => NormalizedTarget,
): string {
  try {
    const nextTarget = parse(nextHref, {
      allowedPorts: options.allowedPorts,
      allowIpLiterals: options.allowIpLiterals,
    });
    return sanitizeRedirectUrlForMeta(nextTarget);
  } catch {
    // Never fall back to raw URL
    try {
      const u = new URL(nextHref);
      const host = u.hostname || "[unknown-host]";
      return `${u.protocol}//${host}${u.pathname || "/"}`;
    } catch {
      return "[invalid-redirect-location]";
    }
  }
}
