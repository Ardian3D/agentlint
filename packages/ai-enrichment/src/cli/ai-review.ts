/**
 * Offline product-owner AI review output.
 * Pretty JSON on stdout — pipe with Tee-Object / tee for archival.
 * No API key, no internet, mock provider only.
 */
import { runAiReview } from "../fixtures/run-ai-review.js";

async function main(): Promise<void> {
  const doc = await runAiReview();
  // Pretty-printed for human review and Tee-Object capture.
  console.log(JSON.stringify(doc, null, 2));
  if (!doc.allPassed) {
    console.error("ai:review FAILED integrity checks (schema / findingKeys / injection / score)");
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "ai:review failed";
  console.error(message);
  process.exitCode = 1;
});
