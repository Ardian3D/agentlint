import {
  AGENTLINT_USER_AGENT,
  DEFAULT_ALLOWED_PORTS,
  DEFAULT_BODY_TIMEOUT_MS,
  DEFAULT_CONNECT_TIMEOUT_MS,
  DEFAULT_DNS_TIMEOUT_MS,
  DEFAULT_HEADERS_TIMEOUT_MS,
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_MAX_REQUEST_BODY_BYTES,
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_TOTAL_TIMEOUT_MS,
  LIMIT_CEILINGS,
} from "./constants.js";
import type { TargetSafetyConfig } from "./types.js";

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  ceiling: number,
  name: string,
): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  if (n > ceiling) {
    throw new Error(`${name} exceeds maximum allowed value ${ceiling}`);
  }
  return n;
}

function parsePorts(raw: string | undefined): number[] {
  if (!raw || raw.trim() === "") return [...DEFAULT_ALLOWED_PORTS];
  const ports = raw.split(",").map((p) => Number(p.trim()));
  if (ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) {
    throw new Error("TARGET_ALLOWED_PORTS must be a comma-separated list of valid ports");
  }
  // Only allow subset of 80/443 for MVP unless both present
  for (const p of ports) {
    if (p !== 80 && p !== 443) {
      throw new Error("TARGET_ALLOWED_PORTS may only include 80 and/or 443 in MVP");
    }
  }
  return ports;
}

/**
 * Load target-safety configuration from environment with safe defaults and ceilings.
 */
export function loadTargetSafetyConfig(env: NodeJS.ProcessEnv = process.env): TargetSafetyConfig {
  const allowIpLiterals =
    env.AUDIT_IP_LITERAL_ALLOWED === "true" || env.AUDIT_IP_LITERAL_ALLOWED === "1";

  // Never allow private-target bypass flags in production config surface
  if (env.ALLOW_PRIVATE_TARGETS === "true" || env.ALLOW_PRIVATE_TARGETS === "1") {
    throw new Error("ALLOW_PRIVATE_TARGETS is not supported and must not be set");
  }

  return {
    allowedPorts: parsePorts(env.TARGET_ALLOWED_PORTS ?? env.AUDIT_ALLOWED_PORTS),
    allowIpLiterals,
    dnsTimeoutMs: parsePositiveInt(
      env.TARGET_DNS_TIMEOUT_MS,
      DEFAULT_DNS_TIMEOUT_MS,
      LIMIT_CEILINGS.dnsTimeoutMs,
      "TARGET_DNS_TIMEOUT_MS",
    ),
    maxRedirects: parsePositiveInt(
      env.TARGET_MAX_REDIRECTS ?? env.AUDIT_MAX_REDIRECTS,
      DEFAULT_MAX_REDIRECTS,
      LIMIT_CEILINGS.maxRedirects,
      "TARGET_MAX_REDIRECTS",
    ),
    maxResponseBytes: parsePositiveInt(
      env.TARGET_MAX_RESPONSE_BYTES ?? env.AUDIT_MAX_RESPONSE_BYTES,
      DEFAULT_MAX_RESPONSE_BYTES,
      LIMIT_CEILINGS.maxResponseBytes,
      "TARGET_MAX_RESPONSE_BYTES",
    ),
    maxRequestBodyBytes: parsePositiveInt(
      env.TARGET_MAX_REQUEST_BODY_BYTES ?? env.AUDIT_MAX_REQUEST_BODY_BYTES,
      DEFAULT_MAX_REQUEST_BODY_BYTES,
      LIMIT_CEILINGS.maxRequestBodyBytes,
      "TARGET_MAX_REQUEST_BODY_BYTES",
    ),
    connectTimeoutMs: parsePositiveInt(
      env.TARGET_CONNECT_TIMEOUT_MS,
      DEFAULT_CONNECT_TIMEOUT_MS,
      LIMIT_CEILINGS.connectTimeoutMs,
      "TARGET_CONNECT_TIMEOUT_MS",
    ),
    headersTimeoutMs: parsePositiveInt(
      env.TARGET_HEADERS_TIMEOUT_MS,
      DEFAULT_HEADERS_TIMEOUT_MS,
      LIMIT_CEILINGS.headersTimeoutMs,
      "TARGET_HEADERS_TIMEOUT_MS",
    ),
    bodyTimeoutMs: parsePositiveInt(
      env.TARGET_BODY_TIMEOUT_MS,
      DEFAULT_BODY_TIMEOUT_MS,
      LIMIT_CEILINGS.bodyTimeoutMs,
      "TARGET_BODY_TIMEOUT_MS",
    ),
    totalTimeoutMs: parsePositiveInt(
      env.TARGET_TOTAL_TIMEOUT_MS,
      DEFAULT_TOTAL_TIMEOUT_MS,
      LIMIT_CEILINGS.totalTimeoutMs,
      "TARGET_TOTAL_TIMEOUT_MS",
    ),
    requestTimeoutMs: parsePositiveInt(
      env.TARGET_REQUEST_TIMEOUT_MS ?? env.AUDIT_REQUEST_TIMEOUT_MS,
      DEFAULT_REQUEST_TIMEOUT_MS,
      LIMIT_CEILINGS.requestTimeoutMs,
      "TARGET_REQUEST_TIMEOUT_MS",
    ),
    userAgent: env.AUDIT_USER_AGENT?.trim() || AGENTLINT_USER_AGENT,
  };
}

export function defaultTargetSafetyConfig(): TargetSafetyConfig {
  return loadTargetSafetyConfig({});
}
