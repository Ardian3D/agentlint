import { parseTargetUrl } from "./parse-target-url.js";
import type { NormalizedTarget } from "./types.js";
import { DEFAULT_ALLOWED_PORTS } from "./constants.js";

/**
 * Canonicalize a target URL for guard + persistence display.
 * Strips credentials (rejected), fragments, and normalizes host casing/punycode.
 */
export function normalizeTargetUrl(
  input: string,
  options: { allowedPorts?: readonly number[]; allowIpLiterals?: boolean } = {},
): NormalizedTarget {
  return parseTargetUrl(input, {
    allowedPorts: options.allowedPorts ?? DEFAULT_ALLOWED_PORTS,
    allowIpLiterals: options.allowIpLiterals ?? false,
  });
}
