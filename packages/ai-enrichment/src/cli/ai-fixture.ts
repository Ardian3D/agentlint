/**
 * Offline AI enrichment fixture runner.
 * No API key, no internet, deterministic mock provider only.
 */
import { runAllAiFixtures } from "../fixtures/run-ai-fixtures.js";

async function main(): Promise<void> {
  const { results, allPassed } = await runAllAiFixtures();
  for (const r of results) {
    console.log(
      JSON.stringify({
        fixture: r.name,
        status: r.status,
        priorities: r.priorities,
        schemaValid: r.schemaValid,
        errorCode: r.errorCode,
        deterministic: r.deterministic,
        scoreUnchanged: r.scoreUnchanged,
        gradeUnchanged: r.gradeUnchanged,
        expected: r.expected,
        actual: r.actual,
      }),
    );
  }
  if (!allPassed) {
    console.error("ai:fixture FAILED");
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify({ ok: true, count: results.length }));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "ai:fixture failed";
  console.error(message);
  process.exitCode = 1;
});
