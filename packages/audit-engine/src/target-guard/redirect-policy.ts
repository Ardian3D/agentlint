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

/** Sanitize redirect hop for metadata (no credentials, truncated query). */
export function sanitizeRedirectUrlForMeta(target: NormalizedTarget): string {
  return `${target.protocol}//${target.hostnameAscii}${target.port === 80 || target.port === 443 ? "" : `:${target.port}`}${target.pathname}`;
}
