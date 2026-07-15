/**
 * Build production packaging images (API, web, migrate).
 * No secrets baked in. No live provider calls.
 */
import { assertRepoFiles, IMAGE_TAGS, REPO_ROOT, run, redact } from "./lib.mjs";

async function build(name, dockerfile, extraArgs = []) {
  const tag = IMAGE_TAGS[name];
  console.log(`\n==> Building ${tag} from ${dockerfile}`);
  const args = ["build", "-f", dockerfile, "-t", tag, ...extraArgs, "."];
  // apt upgrade + full workspace builds can exceed 20m on cold cache/slow registries.
  const result = await run("docker", args, { cwd: REPO_ROOT, timeoutMs: 2_400_000 });
  if (result.code !== 0) {
    console.error(redact(result.stderr || result.stdout).slice(-4000));
    throw new Error(`Docker build failed for ${tag} (exit ${result.code})`);
  }
  console.log(`OK ${tag}`);
  return tag;
}

async function main() {
  assertRepoFiles();
  const available = await run("docker", ["version"], { timeoutMs: 15_000 }).then(
    (r) => r.code === 0,
  );
  if (!available) {
    console.error("Docker is not available; cannot build packaging images.");
    process.exit(2);
  }

  await build("api", "docker/Dockerfile.api");
  await build("web", "docker/Dockerfile.web", [
    "--build-arg",
    "NEXT_PUBLIC_API_BASE_URL=http://localhost:4000",
    "--build-arg",
    "NEXT_PUBLIC_APP_NAME=AgentLint",
  ]);
  await build("migrate", "docker/Dockerfile.migrate");

  console.log("\nAll packaging images built:");
  for (const [k, v] of Object.entries(IMAGE_TAGS)) {
    console.log(`  ${k}: ${v}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
