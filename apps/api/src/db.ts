import pg from "pg";

export type DatabaseClient = {
  pool: pg.Pool;
  ping: () => Promise<{ ok: true } | { ok: false; error: string }>;
  close: () => Promise<void>;
};

export function createDatabaseClient(databaseUrl: string): DatabaseClient {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 10_000,
  });

  return {
    pool,
    async ping() {
      try {
        await pool.query("select 1 as ok");
        return { ok: true as const };
      } catch (error) {
        const message = error instanceof Error ? error.message : "database ping failed";
        // Never include connection string
        return { ok: false as const, error: sanitizeDbError(message) };
      }
    },
    async close() {
      await pool.end();
    },
  };
}

function sanitizeDbError(message: string): string {
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted-database-url]")
    .replace(/password=[^\s&]+/gi, "password=[redacted]");
}
