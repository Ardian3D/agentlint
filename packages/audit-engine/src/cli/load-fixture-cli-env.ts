/**
 * Fail-closed environment loading for the internal audit:fixture CLI.
 *
 * Loads repository-root `.env` via `@agentlint/config` (hosting/shell env wins),
 * then requires DATABASE_URL and PERSISTENCE_HASH_SECRET. Never hard-codes
 * connection strings or secrets. Never logs secret values.
 */
import { assertPersistenceHashSecret, loadRootEnvFile, type NodeEnvName } from "@agentlint/config";
import { requireDatabaseUrl } from "@agentlint/database";

export type FixtureCliEnv = {
  DATABASE_URL: string;
  PERSISTENCE_HASH_SECRET: string;
};

export type LoadFixtureCliEnvOptions = {
  /** Directory to walk upward from when locating monorepo root (default: process.cwd()). */
  startDir?: string;
  /** Target env map (default: process.env). Useful for tests. */
  env?: NodeJS.ProcessEnv;
};

/**
 * Load root `.env` (if present) then resolve fixture CLI required variables.
 * Existing process/hosting environment keys are never overwritten by `.env`.
 */
export function loadFixtureCliEnv(options: LoadFixtureCliEnvOptions = {}): FixtureCliEnv {
  const target = options.env ?? process.env;

  loadRootEnvFile({
    startDir: options.startDir ?? process.cwd(),
    env: target,
  });

  const DATABASE_URL = requireDatabaseUrl(target, { context: "audit:fixture" });

  const rawSecret = target.PERSISTENCE_HASH_SECRET;
  if (typeof rawSecret !== "string" || !rawSecret.trim()) {
    throw new Error(
      "PERSISTENCE_HASH_SECRET is required for audit:fixture. Set an explicit value in the process environment or repository-root .env (see .env.example). Hosting environment variables take priority over .env.",
    );
  }

  const nodeEnv = (target.NODE_ENV as NodeEnvName | undefined) ?? "development";
  const { secret } = assertPersistenceHashSecret(rawSecret, nodeEnv);

  return {
    DATABASE_URL,
    PERSISTENCE_HASH_SECRET: secret,
  };
}
