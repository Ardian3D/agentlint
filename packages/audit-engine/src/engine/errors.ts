import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";

export type AuditTerminalStatus = "rejected" | "failed" | "timed_out";

export class DeterministicAuditError extends Error {
  readonly code: string;
  readonly terminalStatus: AuditTerminalStatus;
  readonly details: Record<string, unknown> | null;

  constructor(
    code: string,
    message: string,
    terminalStatus: AuditTerminalStatus,
    details: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "DeterministicAuditError";
    this.code = code;
    this.terminalStatus = terminalStatus;
    this.details = details;
  }
}

export function mapTargetSafetyToTerminal(error: TargetSafetyError): {
  status: AuditTerminalStatus;
  code: string;
  message: string;
} {
  const code = error.code;
  // Timeouts (DNS / connect / headers / body / total)
  if (
    code === TargetSafetyErrorCode.TARGET_TIMEOUT ||
    code === TargetSafetyErrorCode.TARGET_DNS_TIMEOUT
  ) {
    return { status: "timed_out", code, message: error.message };
  }
  // Policy / SSRF / blocked destinations → rejected
  if (
    code === TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS ||
    code === TargetSafetyErrorCode.TARGET_HOST_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_SCHEME_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_CREDENTIALS_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_PORT_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_IP_LITERAL_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_URL_INVALID ||
    code === TargetSafetyErrorCode.TARGET_DNS_REBINDING_DETECTED ||
    code === TargetSafetyErrorCode.TARGET_CONNECTION_ADDRESS_MISMATCH ||
    code === TargetSafetyErrorCode.TARGET_REDIRECT_BLOCKED ||
    code === TargetSafetyErrorCode.TARGET_REDIRECT_LOOP ||
    code === TargetSafetyErrorCode.TARGET_REDIRECT_LIMIT ||
    code === TargetSafetyErrorCode.TARGET_DNS_EMPTY ||
    code === TargetSafetyErrorCode.TARGET_DNS_RESOLUTION_FAILED ||
    code === TargetSafetyErrorCode.TARGET_HEADER_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_METHOD_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_POST_REDIRECT_NOT_ALLOWED ||
    code === TargetSafetyErrorCode.TARGET_CONTENT_ENCODING_NOT_ALLOWED
  ) {
    return { status: "rejected", code, message: error.message };
  }
  // TLS / oversized / other transport failures → failed
  return { status: "failed", code, message: error.message };
}

export function isTargetSafetyError(error: unknown): error is TargetSafetyError {
  return error instanceof TargetSafetyError;
}
