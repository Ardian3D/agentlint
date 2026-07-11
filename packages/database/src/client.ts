import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { schema } from "./schema/index.js";
import { sanitizeDatabaseMessage } from "./utils/errors.js";

export type Database = NodePgDatabase<typeof schema>;

export type DatabasePoolConfig = {
  connectionString: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
};

export type DatabaseClient = {
  pool: pg.Pool;
  db: Database;
  ping: () => Promise<{ ok: true } | { ok: false; error: string }>;
  close: () => Promise<void>;
  /**
   * Run work in a PostgreSQL transaction.
   * Do not call external network services inside transactions.
   */
  transaction: <T>(fn: (tx: Database) => Promise<T>) => Promise<T>;
};

export function createDatabaseClient(config: DatabasePoolConfig | string): DatabaseClient {
  const resolved: DatabasePoolConfig =
    typeof config === "string" ? { connectionString: config } : config;

  const pool = new pg.Pool({
    connectionString: resolved.connectionString,
    max: resolved.max ?? 10,
    idleTimeoutMillis: resolved.idleTimeoutMillis ?? 10_000,
    connectionTimeoutMillis: resolved.connectionTimeoutMillis ?? 5_000,
  });

  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    async ping() {
      try {
        await pool.query("select 1 as ok");
        return { ok: true as const };
      } catch (error) {
        const message = error instanceof Error ? error.message : "database ping failed";
        return { ok: false as const, error: sanitizeDatabaseMessage(message) };
      }
    },
    async close() {
      await pool.end();
    },
    async transaction(fn) {
      return db.transaction(async (tx) => fn(tx));
    },
  };
}

export type PersistenceEnv = {
  DATABASE_URL: string;
  PERSISTENCE_HASH_SECRET: string;
  DATABASE_POOL_MAX?: number;
  DATABASE_IDLE_TIMEOUT_MS?: number;
  DATABASE_CONNECTION_TIMEOUT_MS?: number;
};

export function createDatabaseClientFromEnv(env: PersistenceEnv): DatabaseClient {
  return createDatabaseClient({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: env.DATABASE_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
  });
}
