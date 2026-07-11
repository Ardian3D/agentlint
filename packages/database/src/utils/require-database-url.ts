/**
 * Fail-closed DATABASE_URL resolution for Drizzle Kit and CLI tools.
 * Never hard-code a connection string. Never log the URL (may contain credentials).
 */

export class MissingDatabaseUrlError extends Error {
  constructor(message = "DATABASE_URL is required") {
    super(message);
    this.name = "MissingDatabaseUrlError";
  }
}

/**
 * Return a non-empty DATABASE_URL from the environment or throw a clear error.
 * Callers should load root `.env` first when running CLI tools locally.
 */
export function requireDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
  options: { context?: string } = {},
): string {
  const raw = env.DATABASE_URL;
  const url = typeof raw === "string" ? raw.trim() : "";
  if (!url) {
    const context = options.context ? ` (${options.context})` : "";
    throw new MissingDatabaseUrlError(
      `DATABASE_URL is required${context}. Set it in the process environment or repository-root .env (gitignored). Hosting environment variables take priority over .env. There is no silent default connection string.`,
    );
  }
  return url;
}
