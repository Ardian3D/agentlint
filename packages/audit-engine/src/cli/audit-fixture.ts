/**
 * Internal fixture runner for Phase 4 verification.
 * Usage: pnpm audit:fixture [fixtureName]
 *
 * Loads repository-root `.env` before reading DATABASE_URL / PERSISTENCE_HASH_SECRET
 * so the command works from monorepo root or packages/audit-engine (pnpm filter cwd).
 */
import { createDatabaseClientFromEnv } from "@agentlint/database";
import { runDeterministicFixtureAudit } from "../fixtures/run-fixture-audit.js";
import { FIXTURE_NAMES, type FixtureName } from "../fixtures/deterministic-fixtures.js";
import { loadFixtureCliEnv } from "./load-fixture-cli-env.js";

async function runOne(fixture: FixtureName, secret: string, dbUrl: string) {
  const client = createDatabaseClientFromEnv({
    DATABASE_URL: dbUrl,
    PERSISTENCE_HASH_SECRET: secret,
  });
  try {
    return await runDeterministicFixtureAudit(
      {
        fixtureName: fixture,
        targetUrl: "https://fixture.example.com/api/health",
        idempotencyKey: `fixture-${fixture}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      },
      { db: client, hashSecret: secret },
    );
  } finally {
    await client.close();
  }
}

async function main() {
  const env = loadFixtureCliEnv();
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
