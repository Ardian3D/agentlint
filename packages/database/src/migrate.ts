import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { loadRootEnvFile } from "@agentlint/config";
import { requireDatabaseUrl } from "./utils/require-database-url.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function resolveMigrationsFolder(): string {
  // Prefer package migrations/ (source layout) over dist-relative
  const candidates = [
    join(__dirname, "..", "migrations"),
    join(process.cwd(), "packages", "database", "migrations"),
    join(process.cwd(), "migrations"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error("Could not locate migrations folder");
}

async function main(): Promise<void> {
  loadRootEnvFile();
  const databaseUrl = requireDatabaseUrl(process.env, { context: "db:migrate" });

  const migrationsFolder = resolveMigrationsFolder();
  const journalPath = join(migrationsFolder, "meta", "_journal.json");
  if (!existsSync(journalPath)) {
    throw new Error(`Migration journal not found at ${journalPath}. Run db:generate first.`);
  }

  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  const db = drizzle(pool);

  try {
    console.log(`Applying migrations from ${migrationsFolder}`);
    await migrate(db, { migrationsFolder });
    const sqlFiles = readdirSync(migrationsFolder).filter((f) => f.endsWith(".sql"));
    console.log(`Migration complete. SQL files present: ${sqlFiles.length}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error("Migration failed:", message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[redacted]"));
  process.exit(1);
});
