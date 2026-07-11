/**
 * Validation for PERSISTENCE_HASH_SECRET.
 * Required in production and whenever sensitive persistence hashing is used.
 * Never log the raw secret value.
 */

const PLACEHOLDER_SECRETS = new Set([
  "",
  "change-me",
  "changeme",
  "secret",
  "dev-secret",
  "persistence-hash-secret-change-me",
  "agentlint-dev-persistence-hash-secret",
  "agentlint-local-dev-persistence-hash-secret",
  "ci-test-persistence-hash-secret-value",
  "test-secret",
  "password",
]);

/** Explicit local development-only secret allowed in NODE_ENV=development (from .env.example). */
export const LOCAL_DEV_PERSISTENCE_HASH_SECRET = "agentlint-local-dev-persistence-hash-secret";

/** Explicit test-only secret pattern helpers. */
export const TEST_PERSISTENCE_HASH_SECRET_MIN_LENGTH = 16;
export const PRODUCTION_PERSISTENCE_HASH_SECRET_MIN_LENGTH = 32;

export type NodeEnvName = "development" | "test" | "production";

export type PersistenceHashSecretResult = {
  secret: string;
  /** Safe warning message — never includes the secret value. */
  warning?: string;
};

function isPlaceholder(secret: string): boolean {
  const normalized = secret.trim().toLowerCase();
  if (PLACEHOLDER_SECRETS.has(secret) || PLACEHOLDER_SECRETS.has(normalized)) {
    return true;
  }
  if (/^(change.?me|replace.?me|your.?secret|todo|xxx+|sample)/i.test(secret)) {
    return true;
  }
  return false;
}

/**
 * Validate PERSISTENCE_HASH_SECRET for the given environment.
 * Does not generate random secrets (stability across restarts is required).
 */
export function assertPersistenceHashSecret(
  secret: string | undefined,
  nodeEnv: NodeEnvName,
): PersistenceHashSecretResult {
  const value = secret?.trim() ?? "";

  if (nodeEnv === "production") {
    if (!value) {
      throw new Error(
        "PERSISTENCE_HASH_SECRET is required in production (used for idempotency, badge, ownership, and payment reference hashes)",
      );
    }
    if (value.length < PRODUCTION_PERSISTENCE_HASH_SECRET_MIN_LENGTH) {
      throw new Error(
        `PERSISTENCE_HASH_SECRET must be at least ${PRODUCTION_PERSISTENCE_HASH_SECRET_MIN_LENGTH} characters in production`,
      );
    }
    if (isPlaceholder(value) || value === LOCAL_DEV_PERSISTENCE_HASH_SECRET) {
      throw new Error(
        "PERSISTENCE_HASH_SECRET uses a placeholder or development-only value; refuse to start in production",
      );
    }
    return { secret: value };
  }

  if (nodeEnv === "test") {
    if (!value) {
      throw new Error(
        "PERSISTENCE_HASH_SECRET is required in test; set an explicit test-only secret (not a production value)",
      );
    }
    // Reject weak placeholders before length check so error messages stay intentional.
    if (
      value === "change-me" ||
      value === "secret" ||
      value === "password" ||
      value === "changeme" ||
      value === "dev-secret"
    ) {
      throw new Error("PERSISTENCE_HASH_SECRET must not use a weak placeholder in test");
    }
    if (value.length < TEST_PERSISTENCE_HASH_SECRET_MIN_LENGTH) {
      throw new Error(
        `PERSISTENCE_HASH_SECRET must be at least ${TEST_PERSISTENCE_HASH_SECRET_MIN_LENGTH} characters in test`,
      );
    }
    if (value === LOCAL_DEV_PERSISTENCE_HASH_SECRET) {
      return {
        secret: value,
        warning: "Using development-local PERSISTENCE_HASH_SECRET in test environment",
      };
    }
    return { secret: value };
  }

  // development
  if (!value) {
    throw new Error(
      "PERSISTENCE_HASH_SECRET must not be empty. Set an explicit local development secret in the repository-root .env (see .env.example).",
    );
  }
  if (value.length < TEST_PERSISTENCE_HASH_SECRET_MIN_LENGTH) {
    throw new Error(
      `PERSISTENCE_HASH_SECRET must be at least ${TEST_PERSISTENCE_HASH_SECRET_MIN_LENGTH} characters in development`,
    );
  }
  if (isPlaceholder(value) && value !== LOCAL_DEV_PERSISTENCE_HASH_SECRET) {
    throw new Error(
      "PERSISTENCE_HASH_SECRET uses a weak placeholder; use the explicit local development value from .env.example or a stronger secret",
    );
  }

  const warning =
    value === LOCAL_DEV_PERSISTENCE_HASH_SECRET
      ? "Using development-only PERSISTENCE_HASH_SECRET (not valid for production)"
      : undefined;

  return { secret: value, warning };
}

export function isPersistenceHashPlaceholder(secret: string): boolean {
  return isPlaceholder(secret) || secret === LOCAL_DEV_PERSISTENCE_HASH_SECRET;
}
