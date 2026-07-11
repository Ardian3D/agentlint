import { TargetSafetyError, TargetSafetyErrorCode } from "./errors.js";
import { BLOCKED_HOSTNAME_SUFFIXES, BLOCKED_HOSTNAMES } from "./constants.js";
import type { NormalizedTarget } from "./types.js";
import { classifyIp, tryCoerceHostToIp } from "./classify-ip.js";

/**
 * Hostname policy checks after structural parse.
 */
export function validateHostnamePolicy(target: NormalizedTarget): void {
  const host = target.hostnameAscii.toLowerCase();

  if (!host) {
    throw new TargetSafetyError(TargetSafetyErrorCode.TARGET_HOST_NOT_ALLOWED, "Hostname is empty");
  }

  if (BLOCKED_HOSTNAMES.includes(host)) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_HOST_NOT_ALLOWED,
      "Hostname is not allowed",
      { hostname: host },
    );
  }

  for (const suffix of BLOCKED_HOSTNAME_SUFFIXES) {
    if (host === suffix.slice(1) || host.endsWith(suffix)) {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_HOST_NOT_ALLOWED,
        "Hostname suffix is not allowed",
        { hostname: host },
      );
    }
  }

  // localhost subdomains e.g. foo.localhost
  if (host.endsWith(".localhost") || host === "localhost") {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_HOST_NOT_ALLOWED,
      "Localhost hostnames are not allowed",
      { hostname: host },
    );
  }

  // Single-label hosts (no dot) other than valid multi-label DNS are high risk
  // Allow only if multi-label public DNS (contains a dot) or is IP (handled elsewhere)
  if (!host.includes(".") && !target.isIpLiteral) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_HOST_NOT_ALLOWED,
      "Single-label hostnames are not allowed",
      { hostname: host },
    );
  }

  // If hostname is IP-like after coercion, classify and block non-public
  const coerced = tryCoerceHostToIp(host);
  if (coerced) {
    const { classification } = classifyIp(coerced);
    if (classification !== "public") {
      throw new TargetSafetyError(
        TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
        "Host resolves to a non-public address class",
        { hostname: host, classification },
      );
    }
  }
}
