/**
 * Internal fixture runner for Phase 4 manual/CI verification.
 * Usage: pnpm audit:fixture [fixtureName]
 * Runs twice and asserts deterministic score/findings keys.
 */
import { createDatabaseClientFromEnv } from "@agentlint/database";
import { assertPersistenceHashSecret } from "@agentlint/config";
import { runDeterministicAudit } from "../engine/run-deterministic-audit.js";
import { FIXTURE_NAMES, type FixtureName } from "../fixtures/deterministic-fixtures.js";

function loadEnv(): { DATABASE_URL: string; PERSISTENCE_HASH_SECRET: string } {
  const DATABASE_URL = process.env.DATABASE_URL;
  if (!DATABASE_URL) {
    throw new Error("DATABASE_URL is required for audit:fixture");
  }
  const rawSecret =
    process.env.PERSISTENCE_HASH_SECRET ?? "dev-only-persistence-hash-secret-32chars!!";
  const { secret } = assertPersistenceHashSecret(
    rawSecret,
    (process.env.NODE_ENV as "development" | "test" | "production") ?? "development",
  );
  return { DATABASE_URL, PERSISTENCE_HASH_SECRET: secret };
}

async function runOne(fixture: FixtureName, secret: string, dbUrl: string) {
  const client = createDatabaseClientFromEnv({
    DATABASE_URL: dbUrl,
    PERSISTENCE_HASH_SECRET: secret,
  });
  try {
    const result = await runDeterministicAudit(
      {
        targetUrl: "https://fixture.example.com/api/health",
        source: "internal",
        mode: "passive_public",
        fixtureName: fixture,
        idempotencyKey: `fixture-${fixture}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      },
      { db: client, hashSecret: secret },
    );
    return result;
  } finally {
    await client.close();
  }
}

async function main() {
  const env = loadEnv();
  const arg = process.argv[2];
  const fixtures: FixtureName[] = arg ? [arg as FixtureName] : [...FIXTURE_NAMES];

  for (const name of fixtures) {
    if (!(FIXTURE_NAMES as readonly string[]).includes(name)) {
      console.error(`Unknown fixture: ${name}`);
      process.exit(1);
    }
    const a = await runOne(name, env.PERSISTENCE_HASH_SECRET, env.DATABASE_URL);
    const b = await runOne(name, env.PERSISTENCE_HASH_SECRET, env.DATABASE_URL);

    const keysA = a.findings
      .map((f) => f.findingKey)
      .sort()
      .join("|");
    const keysB = b.findings
      .map((f) => f.findingKey)
      .sort()
      .join("|");
    const scoreMatch = a.overallScore === b.overallScore && a.grade === b.grade;

    console.log(
      JSON.stringify(
        {
          fixture: name,
          run1: {
            status: a.status,
            score: a.overallScore,
            grade: a.grade,
            findings: a.findings.length,
            keys: a.findings.map((f) => f.findingKey),
          },
          run2: {
            status: b.status,
            score: b.overallScore,
            grade: b.grade,
            findings: b.findings.length,
          },
          deterministic: scoreMatch && keysA === keysB,
        },
        null,
        2,
      ),
    );

    if (!(scoreMatch && keysA === keysB)) {
      console.error(`Fixture ${name} is not deterministic across two runs`);
      process.exit(1);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
