import { defineConfig } from "drizzle-kit";

/**
 * Drizzle Kit configuration.
 * Migrations are generated into ./migrations and applied via `pnpm db:migrate`.
 * Do not use push as a production workflow.
 */
export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint",
  },
  strict: true,
  verbose: true,
});
