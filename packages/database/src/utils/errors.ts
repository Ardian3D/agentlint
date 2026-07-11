import { DomainError, DomainErrorCode } from "@agentlint/shared";

const URL_PATTERN = /postgres(?:ql)?:\/\/[^\s]+/gi;
const PASSWORD_PATTERN = /password=[^\s&]+/gi;

export function sanitizeDatabaseMessage(message: string): string {
  return message
    .replace(URL_PATTERN, "[redacted-database-url]")
    .replace(PASSWORD_PATTERN, "password=[redacted]")
    .replace(/[A-Za-z0-9+/=]{40,}/g, "[redacted-long-token]");
}

/** Walk Error.cause / driver wrappers to find a PostgreSQL SQLSTATE code. */
export function extractPostgresErrorCode(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (typeof current === "object" && current !== null) {
      if ("code" in current && (current as { code: unknown }).code != null) {
        const code = String((current as { code: unknown }).code);
        // PostgreSQL SQLSTATE is 5 characters (e.g. 23505); also accept driver codes.
        if (/^[0-9A-Z]{5}$/.test(code) || code === "ECONNREFUSED") {
          return code;
        }
      }
      if ("cause" in current) {
        current = (current as { cause: unknown }).cause;
        continue;
      }
    }
    break;
  }
  return "";
}

export function mapDatabaseError(error: unknown): DomainError {
  if (error instanceof DomainError) {
    return error;
  }

  const message = error instanceof Error ? error.message : "Database operation failed";
  const sanitized = sanitizeDatabaseMessage(message);
  const code = extractPostgresErrorCode(error);

  if (code === "23505" || /duplicate key value|unique constraint/i.test(message)) {
    return new DomainError(DomainErrorCode.CONFLICT, "Unique constraint violation", {
      cause: sanitized,
    });
  }

  if (code === "23503" || /foreign key constraint/i.test(message)) {
    return new DomainError(
      DomainErrorCode.CONSTRAINT_VIOLATION,
      "Foreign key constraint violation",
      {
        cause: sanitized,
      },
    );
  }

  if (code === "23514" || /check constraint/i.test(message)) {
    return new DomainError(DomainErrorCode.CONSTRAINT_VIOLATION, "Check constraint violation", {
      cause: sanitized,
    });
  }

  if (code === "ECONNREFUSED" || code === "57P01" || /connect/i.test(sanitized)) {
    return new DomainError(DomainErrorCode.DATABASE_UNAVAILABLE, "Database unavailable", {
      cause: sanitized,
    });
  }

  return new DomainError(DomainErrorCode.DATABASE_UNAVAILABLE, "Database operation failed", {
    cause: sanitized,
  });
}
