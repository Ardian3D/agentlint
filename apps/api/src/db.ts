import {
  createDatabaseClient as createAgentLintDatabaseClient,
  type DatabaseClient as AgentLintDatabaseClient,
} from "@agentlint/database";

/**
 * API readiness uses the shared database client foundation (pool + ping + close).
 * Response contract for /ready remains unchanged.
 */
export type DatabaseClient = Pick<AgentLintDatabaseClient, "pool" | "ping" | "close">;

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
