/**
 * Persistence / domain error codes used across packages.
 * API layers map these to HTTP envelopes in later phases.
 */
export const DomainErrorCode = {
  DATABASE_UNAVAILABLE: "DATABASE_UNAVAILABLE",
  AUDIT_NOT_FOUND: "AUDIT_NOT_FOUND",
  TARGET_NOT_FOUND: "TARGET_NOT_FOUND",
  REPORT_NOT_FOUND: "REPORT_NOT_FOUND",
  REPORT_ALREADY_FINALIZED: "REPORT_ALREADY_FINALIZED",
  IDEMPOTENCY_CONFLICT: "IDEMPOTENCY_CONFLICT",
  INVALID_STATE_TRANSITION: "INVALID_STATE_TRANSITION",
  DUPLICATE_PAYMENT_REFERENCE: "DUPLICATE_PAYMENT_REFERENCE",
  INVALID_REPORT_SNAPSHOT: "INVALID_REPORT_SNAPSHOT",
  INVALID_INPUT: "INVALID_INPUT",
  CONSTRAINT_VIOLATION: "CONSTRAINT_VIOLATION",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
} as const;

export type DomainErrorCode = (typeof DomainErrorCode)[keyof typeof DomainErrorCode];

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: unknown;

  constructor(code: DomainErrorCode, message: string, details: unknown = null) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
