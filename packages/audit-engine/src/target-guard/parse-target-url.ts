import { isIP } from "node:net";
import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import { ALLOWED_SCHEMES, DEFAULT_ALLOWED_PORTS } from "./constants.js";
import type { HttpScheme, NormalizedTarget } from "./types.js";
import { tryCoerceHostToIp } from "./classify-ip.js";

function isAllowedScheme(protocol: string): protocol is HttpScheme {
  return (ALLOWED_SCHEMES as readonly string[]).includes(protocol);
}

/**
 * Parse and validate structural URL properties.
 * Uses WHATWG URL parser as the primary parser (not regex).
 */
export function parseTargetUrl(
  input: string,
  options: { allowedPorts?: readonly number[]; allowIpLiterals?: boolean } = {},
): NormalizedTarget {
  const allowedPorts = options.allowedPorts ?? DEFAULT_ALLOWED_PORTS;
  const allowIpLiterals = options.allowIpLiterals ?? false;

  if (typeof input !== "string" || input.trim() === "") {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_URL_INVALID,
      "Target URL is empty or not a string",
    );
  }

  const trimmed = input.trim();

  // Protocol-relative URLs
  if (trimmed.startsWith("//")) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_SCHEME_NOT_ALLOWED,
      "Protocol-relative URLs are not allowed",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_URL_INVALID,
      "Target URL is malformed",
    );
  }

  if (!isAllowedScheme(parsed.protocol)) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_SCHEME_NOT_ALLOWED,
      `Scheme ${parsed.protocol || "(empty)"} is not allowed; only http: and https:`,
      { scheme: parsed.protocol },
    );
  }

  if (parsed.username || parsed.password) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_CREDENTIALS_NOT_ALLOWED,
      "Embedded URL credentials are not allowed",
    );
  }

  // Host includes port; hostname does not
  let hostname = parsed.hostname;
  if (!hostname) {
    throw new TargetSafetyError(TargetSafetyErrorCode.TARGET_URL_INVALID, "Hostname is empty");
  }

  // Strip brackets from IPv6 literals for classification
  const hostnameForIp = hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;

  // Trailing-dot FQDNs: normalize by removing trailing dot for checks
  const hostnameNoDot = hostname.replace(/\.$/, "");
  hostname = hostnameNoDot;

  // Lowercase hostname (ASCII). For IDN, URL.hostname is typically already punycode in Node.
  const hostnameAscii = hostname.toLowerCase();

  // Reject userinfo confusion patterns that some parsers mishandle
  // e.g. http://public.com@127.0.0.1/ — URL parser places public.com in username
  // Already rejected via username check above.

  const coerced = tryCoerceHostToIp(hostnameAscii);
  const isLiteral = isIP(hostnameForIp.replace(/\.$/, "")) !== 0 || coerced !== null;

  if (isLiteral && !allowIpLiterals) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_IP_LITERAL_NOT_ALLOWED,
      "IP-literal targets are not allowed",
      { hostname: hostnameAscii },
    );
  }

  // Alternative IP encodings used as hostname: treat as IP literal for blocking
  if (coerced && !allowIpLiterals) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_IP_LITERAL_NOT_ALLOWED,
      "Encoded or abbreviated IP hostnames are not allowed",
      { hostname: hostnameAscii },
    );
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TargetSafetyError(TargetSafetyErrorCode.TARGET_PORT_NOT_ALLOWED, "Invalid port", {
      port,
    });
  }

  if (!allowedPorts.includes(port)) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_PORT_NOT_ALLOWED,
      `Port ${port} is not allowed`,
      { port, allowedPorts: [...allowedPorts] },
    );
  }

  // Rebuild normalized href without credentials, without fragment, default ports omitted
  const path = parsed.pathname || "/";
  const search = parsed.search; // includes leading ?
  const defaultPort =
    (parsed.protocol === "https:" && port === 443) || (parsed.protocol === "http:" && port === 80);
  const hostPort = defaultPort ? hostnameAscii : `${hostnameAscii}:${port}`;
  // IPv6 normalized form keeps brackets in URL.host
  const hostForHref =
    isIP(hostnameForIp) === 6
      ? defaultPort
        ? `[${hostnameAscii}]`
        : `[${hostnameAscii}]:${port}`
      : hostPort;

  const normalizedHref = `${parsed.protocol}//${hostForHref}${path}${search}`;

  return {
    input: trimmed,
    href: parsed.href,
    origin: parsed.origin,
    protocol: parsed.protocol,
    hostname: hostnameAscii,
    hostnameAscii,
    port,
    pathname: path,
    search,
    normalizedHref,
    isIpLiteral: isLiteral || coerced !== null,
  };
}
