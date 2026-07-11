import { DomainError, DomainErrorCode } from "@agentlint/shared";

const URL_PATTERN = /postgres(?:ql)?:\/\/[^\s]+/gi;
const PASSWORD_PATTERN = /password=[^\s&]+/gi;

export function sanitizeDatabaseMessage(message: string): string {
  return message
    .replace(URL_PATTERN, "[redacted-database-url]")
    .replace(PASSWORD_PATTERN, "password=[redacted]")
    .replace(/[A-Za-z0-9+/=]{40,}/g, "[redacted-long-token]");
}

export function mapDatabaseError(error: unknown): DomainError {
  if (error instanceof DomainError) {
    return error;
  }

  const message = error instanceof Error ? error.message : "Database operation failed";
  const sanitized = sanitizeDatabaseMessage(message);
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";

  if (code === "23505") {
    return new DomainError(DomainErrorCode.CONFLICT, "Unique constraint violation", {
      cause: sanitized,
    });
  }

  if (code === "23503") {
    return new DomainError(
      DomainErrorCode.CONSTRAINT_VIOLATION,
      "Foreign key constraint violation",
      {
        cause: sanitized,
      },
    );
  }

  if (code === "23514") {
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
