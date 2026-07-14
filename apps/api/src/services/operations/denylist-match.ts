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

/** Lowercase + IDNA (URL hostname already punycode when parsed via URL). */
export function normalizeHostnameForDenylist(hostname: string): string {
  const trimmed = hostname.trim().toLowerCase().replace(/\.$/, "");
  // Strip brackets from IPv6 literals if present (denylist prefers hostnames).
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  try {
    // URL parsing normalizes IDNA to ASCII (punycode).
    const u = new URL(`https://${trimmed}`);
    return u.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return trimmed;
  }
}

export function normalizeOriginForDenylist(origin: string): string {
  try {
    const u = new URL(origin);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return origin.trim().toLowerCase();
    }
    const host = normalizeHostnameForDenylist(u.hostname);
    const port = u.port || (u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "");
    const defaultPort = u.protocol === "https:" ? "443" : "80";
    const portPart = port && port !== defaultPort ? `:${port}` : "";
    return `${u.protocol}//${host}${portPart}`;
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
