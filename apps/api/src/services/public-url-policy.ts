/**
 * Phase 6 MVP public URL query policy (fail-closed).
 * Server authority — client validation is UX only.
 *
 * Reject:
 * - embedded username/password
 * - non-empty query string
 * - fragment
 *
 * Never include raw URL or query values in errors or logs.
 */

export type PublicUrlPolicyResult =
  | { ok: true; sanitizedUrl: string; hostname: string }
  | {
      ok: false;
      code:
        | "PUBLIC_URL_QUERY_NOT_ALLOWED"
        | "PUBLIC_URL_CREDENTIALS_NOT_ALLOWED"
        | "PUBLIC_URL_INVALID";
      message: string;
    };

/**
 * Structural public-target URL policy for POST /api/v1/audits.
 * Does not perform DNS / private-network checks (TargetSafetyGuard remains authority for those).
 */
export function assertPublicAuditUrlPolicy(raw: string): PublicUrlPolicyResult {
  if (typeof raw !== "string" || !raw.trim()) {
    return {
      ok: false,
      code: "PUBLIC_URL_INVALID",
      message: "The target URL is invalid or unsupported.",
    };
  }

  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return {
      ok: false,
      code: "PUBLIC_URL_INVALID",
      message: "The target URL is invalid or unsupported.",
    };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return {
      ok: false,
      code: "PUBLIC_URL_INVALID",
      message: "The target URL is invalid or unsupported.",
    };
  }

  if (url.username || url.password) {
    return {
      ok: false,
      code: "PUBLIC_URL_CREDENTIALS_NOT_ALLOWED",
      message: "URLs with embedded credentials are not allowed.",
    };
  }

  // Fail-closed: any non-empty query or fragment is rejected for public MVP.
  if (url.search && url.search !== "?") {
    return {
      ok: false,
      code: "PUBLIC_URL_QUERY_NOT_ALLOWED",
      message:
        "Public audit URLs must not include query parameters. Remove ?… from the URL and try again.",
    };
  }

  if (url.hash) {
    return {
      ok: false,
      code: "PUBLIC_URL_QUERY_NOT_ALLOWED",
      message:
        "Public audit URLs must not include fragments. Remove #… from the URL and try again.",
    };
  }

  // Also reject if the raw string clearly contains query/fragment that URL may have normalized away oddly
  const trimmed = raw.trim();
  if (trimmed.includes("?") || trimmed.includes("#")) {
    return {
      ok: false,
      code: "PUBLIC_URL_QUERY_NOT_ALLOWED",
      message: "Public audit URLs must not include credentials, query parameters, or fragments.",
    };
  }

  const hostname = url.hostname.toLowerCase();
  if (!hostname) {
    return {
      ok: false,
      code: "PUBLIC_URL_INVALID",
      message: "The target URL is invalid or unsupported.",
    };
  }

  // Rebuild without credentials/query/fragment (path allowed)
  const path = url.pathname || "/";
  const port =
    url.port &&
    !(
      (url.protocol === "https:" && url.port === "443") ||
      (url.protocol === "http:" && url.port === "80")
    )
      ? `:${url.port}`
      : "";
  const sanitizedUrl = `${url.protocol}//${hostname}${port}${path}`;

  return { ok: true, sanitizedUrl, hostname };
}
