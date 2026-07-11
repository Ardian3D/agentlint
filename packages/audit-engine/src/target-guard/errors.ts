export const TargetSafetyErrorCode = {
  TARGET_URL_INVALID: "TARGET_URL_INVALID",
  TARGET_SCHEME_NOT_ALLOWED: "TARGET_SCHEME_NOT_ALLOWED",
  TARGET_CREDENTIALS_NOT_ALLOWED: "TARGET_CREDENTIALS_NOT_ALLOWED",
  TARGET_PORT_NOT_ALLOWED: "TARGET_PORT_NOT_ALLOWED",
  TARGET_HOST_NOT_ALLOWED: "TARGET_HOST_NOT_ALLOWED",
  TARGET_IP_LITERAL_NOT_ALLOWED: "TARGET_IP_LITERAL_NOT_ALLOWED",
  TARGET_RESOLVES_TO_PRIVATE_ADDRESS: "TARGET_RESOLVES_TO_PRIVATE_ADDRESS",
  TARGET_DNS_RESOLUTION_FAILED: "TARGET_DNS_RESOLUTION_FAILED",
  TARGET_DNS_EMPTY: "TARGET_DNS_EMPTY",
  TARGET_DNS_TIMEOUT: "TARGET_DNS_TIMEOUT",
  TARGET_REDIRECT_BLOCKED: "TARGET_REDIRECT_BLOCKED",
  TARGET_REDIRECT_LOOP: "TARGET_REDIRECT_LOOP",
  TARGET_REDIRECT_LIMIT: "TARGET_REDIRECT_LIMIT",
  TARGET_DNS_REBINDING_DETECTED: "TARGET_DNS_REBINDING_DETECTED",
  TARGET_CONNECTION_ADDRESS_MISMATCH: "TARGET_CONNECTION_ADDRESS_MISMATCH",
  TARGET_TIMEOUT: "TARGET_TIMEOUT",
  TARGET_RESPONSE_TOO_LARGE: "TARGET_RESPONSE_TOO_LARGE",
  TARGET_TLS_ERROR: "TARGET_TLS_ERROR",
  TARGET_METHOD_NOT_ALLOWED: "TARGET_METHOD_NOT_ALLOWED",
  TARGET_REQUEST_BODY_TOO_LARGE: "TARGET_REQUEST_BODY_TOO_LARGE",
  OPENAPI_EXTERNAL_REF_NOT_ALLOWED: "OPENAPI_EXTERNAL_REF_NOT_ALLOWED",
} as const;

export type TargetSafetyErrorCode =
  (typeof TargetSafetyErrorCode)[keyof typeof TargetSafetyErrorCode];

/**
 * Domain error for target safety / SSRF controls.
 * Messages are safe for logs; details must not include secrets or raw credentials.
 */
export class TargetSafetyError extends Error {
  readonly code: TargetSafetyErrorCode;
  readonly details: Record<string, unknown> | null;

  constructor(
    code: TargetSafetyErrorCode,
    message: string,
    details: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "TargetSafetyError";
    this.code = code;
    this.details = details;
  }
}

export function isTargetSafetyError(error: unknown): error is TargetSafetyError {
  return error instanceof TargetSafetyError;
}
