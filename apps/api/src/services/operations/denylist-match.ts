/**
 * Deterministic target denylist matching (Phase 8).
 * No user-supplied regular expressions.
 */

import type { DenylistRuleType, TargetDenylistRecord } from "@agentlint/database";

export type DenylistMatchResult =
  | { blocked: false }
  | {
      blocked: true;
      ruleId: string;
      ruleType: DenylistRuleType;
      reasonCode: string;
    };

/**
 * Lowercase + trailing-dot strip + IDNA/punycode via URL parser.
 * Confusable homoglyphs are NOT fully folded — residual risk documented.
 * Operators should block both Unicode and punycode forms when needed.
 */
export function normalizeHostnameForDenylist(hostname: string): string {
  let trimmed = hostname.trim().toLowerCase().replace(/\.$/, "");
  // Strip brackets from IPv6 literals if present.
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    trimmed = trimmed.slice(1, -1);
  }
  // Reject empty / credential-like fragments early
  if (!trimmed || trimmed.includes("@") || trimmed.includes("/") || trimmed.includes("?")) {
    return trimmed.replace(/[@/?#].*$/, "");
  }
  try {
    // URL parsing normalizes IDNA to ASCII (punycode).
    const u = new URL(
      `https://${trimmed.includes(":") && !trimmed.includes(".") ? `[${trimmed}]` : trimmed}`,
    );
    return u.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return trimmed;
  }
}

/**
 * Normalize origin for exact_origin rules:
 * scheme://host[:non-default-port]
 * Default ports 80/443 omitted. IPv6 hosts bracketed when needed.
 */
export function normalizeOriginForDenylist(origin: string): string {
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return origin.trim().toLowerCase();
    }
    const host = normalizeHostnameForDenylist(u.hostname);
    const isV6 = host.includes(":");
    const hostPart = isV6 ? `[${host}]` : host;
    const port = u.port || (u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "");
    const defaultPort = u.protocol === "https:" ? "443" : "80";
    const portPart = port && port !== defaultPort ? `:${port}` : "";
    return `${u.protocol}//${hostPart}${portPart}`;
  } catch {
    return origin.trim().toLowerCase();
  }
}

/**
 * hostname_suffix: value "example.com" matches "example.com" and "a.example.com",
 * but not "notexample.com". Leading dot on rule value is optional.
 */
export function hostnameMatchesSuffix(hostname: string, suffixRule: string): boolean {
  const host = normalizeHostnameForDenylist(hostname);
  const suffix = normalizeHostnameForDenylist(suffixRule.replace(/^\./, ""));
  if (!host || !suffix) return false;
  if (host === suffix) return true;
  return host.endsWith(`.${suffix}`);
}

export function matchDenylist(
  hostname: string,
  rules: TargetDenylistRecord[],
  origin?: string | null,
): DenylistMatchResult {
  const host = normalizeHostnameForDenylist(hostname);
  const originNorm = origin ? normalizeOriginForDenylist(origin) : null;
  const now = Date.now();

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.expiresAt && new Date(rule.expiresAt).getTime() <= now) continue;

    if (rule.ruleType === "exact_hostname") {
      if (host === normalizeHostnameForDenylist(rule.normalizedValue)) {
        return {
          blocked: true,
          ruleId: rule.id,
          ruleType: rule.ruleType,
          reasonCode: rule.reasonCode,
        };
      }
    } else if (rule.ruleType === "hostname_suffix") {
      if (hostnameMatchesSuffix(host, rule.normalizedValue)) {
        return {
          blocked: true,
          ruleId: rule.id,
          ruleType: rule.ruleType,
          reasonCode: rule.reasonCode,
        };
      }
    } else if (rule.ruleType === "exact_origin" && originNorm) {
      if (originNorm === normalizeOriginForDenylist(rule.normalizedValue)) {
        return {
          blocked: true,
          ruleId: rule.id,
          ruleType: rule.ruleType,
          reasonCode: rule.reasonCode,
        };
      }
    }
  }

  return { blocked: false };
}
