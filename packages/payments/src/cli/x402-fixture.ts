import { runAllX402Fixtures } from "../fixtures/run-x402-fixtures.js";

async function main(): Promise<void> {
  const { passed, failed, results } = await runAllX402Fixtures();
  for (const r of results) {
    const mark = r.ok ? "PASS" : "FAIL";
    console.log(`${mark}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
  }
  console.log(`\nx402 fixtures: ${passed} passed, ${failed} failed, ${results.length} total`);
  if (failed > 0) process.exit(1);
}

main().catch((err: unknown) => {
  console.error("x402:fixture failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
