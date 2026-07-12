import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import { AGENTLINT_USER_AGENT } from "../target-guard/constants.js";

/** Caller-supplied headers that may be forwarded (lowercase names). */
export const CALLER_HEADER_ALLOWLIST = Object.freeze([
  "accept",
  "content-type",
  "x-request-id",
] as const);

/** Headers that callers must never set (lowercase). */
export const CALLER_HEADER_BLOCKLIST = Object.freeze([
  "host",
  "user-agent",
  "cookie",
  "authorization",
  "proxy-authorization",
  "connection",
  "proxy-connection",
  "upgrade",
  "transfer-encoding",
  "content-length",
  "expect",
  "te",
  "trailer",
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "accept-encoding", // server-controlled compression policy
] as const);

export type BuiltRequestHeaders = {
  headers: Record<string, string>;
  rejected: string[];
};

/**
 * Build outbound request headers:
 * - Normalize names to lowercase
 * - Allow only CALLER_HEADER_ALLOWLIST from input
 * - Always set server-controlled host, user-agent, accept-encoding
 */
export function buildOutboundRequestHeaders(input: {
  callerHeaders?: Record<string, string>;
  host: string;
  userAgent?: string;
  defaultAccept?: string;
}): BuiltRequestHeaders {
  const rejected: string[] = [];
  const out: Record<string, string> = {};

  if (input.callerHeaders) {
    for (const [rawName, value] of Object.entries(input.callerHeaders)) {
      const name = rawName.toLowerCase().trim();
      if (!name) continue;

      if ((CALLER_HEADER_BLOCKLIST as readonly string[]).includes(name)) {
        rejected.push(name);
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_HEADER_NOT_ALLOWED,
          `Request header "${rawName}" is not allowed`,
          { header: name },
        );
      }

      if (!(CALLER_HEADER_ALLOWLIST as readonly string[]).includes(name)) {
        rejected.push(name);
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_HEADER_NOT_ALLOWED,
          `Request header "${rawName}" is not in the allowlist`,
          { header: name },
        );
      }

      if (typeof value !== "string") {
        throw new TargetSafetyError(
          TargetSafetyErrorCode.TARGET_HEADER_NOT_ALLOWED,
          "Header values must be strings",
          { header: name },
        );
      }
      out[name] = value;
    }
  }

  // Server-controlled (always win)
  out.host = input.host;
  out["user-agent"] = input.userAgent ?? AGENTLINT_USER_AGENT;
  // Compression policy A: request identity only
  out["accept-encoding"] = "identity";
  if (!out.accept) {
    out.accept = input.defaultAccept ?? "*/*";
  }

  return { headers: out, rejected };
}
