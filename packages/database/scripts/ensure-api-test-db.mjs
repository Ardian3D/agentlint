import pg from "pg";

const adminUrl =
  process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint";
const dbName = "agentlint_api_test";

const client = new pg.Client({ connectionString: adminUrl });
await client.connect();
const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
if (exists.rowCount === 0) {
  await client.query(`CREATE DATABASE ${dbName}`);
  console.log(`created ${dbName}`);
} else {
  console.log(`${dbName} exists`);
}
await client.end();
