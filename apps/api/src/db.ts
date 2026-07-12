import {
  createDatabaseClient as createAgentLintDatabaseClient,
  type DatabaseClient as AgentLintDatabaseClient,
} from "@agentlint/database";

/**
 * Full shared database client (pool + db + transaction + ping + close).
 * Phase 6 public audit routes need db/transaction for repositories.
 */
export type DatabaseClient = AgentLintDatabaseClient;

export function createDatabaseClient(
  databaseUrl: string,
  options: {
    max?: number;
    idleTimeoutMillis?: number;
    connectionTimeoutMillis?: number;
  } = {},
): DatabaseClient {
  return createAgentLintDatabaseClient({
    connectionString: databaseUrl,
    max: options.max ?? 5,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 10_000,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 3_000,
  });
}
