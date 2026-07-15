/**
 * Lightweight unit tests for packaging static guarantees (no Docker required).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

describe("packaging manifests", () => {
  it("has production Dockerfiles and compose", () => {
    for (const p of [
      "docker/Dockerfile.api",
      "docker/Dockerfile.web",
      "docker/Dockerfile.migrate",
      "docker/packaging/docker-compose.yml",
      ".dockerignore",
    ]) {
      assert.equal(existsSync(join(root, p)), true, p);
    }
  });

  it("compose does not publish postgres/redis to host", () => {
    const compose = read("docker/packaging/docker-compose.yml");
    assert.match(compose, /expose:\s*\n\s*-\s*"5432"/);
    assert.match(compose, /expose:\s*\n\s*-\s*"6379"/);
    // No host port publish for db/cache
    assert.doesNotMatch(compose, /["']5432:5432["']/);
    assert.doesNotMatch(compose, /["']6379:6379["']/);
  });

  it("API Dockerfile uses non-root compiled entry", () => {
    const df = read("docker/Dockerfile.api");
    assert.match(df, /USER agentlint/);
    assert.match(df, /CMD \["node", "dist\/server\.js"\]/);
    // Runtime CMD must be node compiled JS (comment may mention "no tsx")
    assert.doesNotMatch(df, /CMD \[.*tsx/);
    assert.doesNotMatch(df, /COPY[^\n]*\.env/);
  });

  it("web Dockerfile uses standalone and build-arg public URL", () => {
    const df = read("docker/Dockerfile.web");
    assert.match(df, /NEXT_PUBLIC_API_BASE_URL/);
    assert.match(df, /standalone/);
    assert.match(df, /USER agentlint/);
  });

  it("migrate is separate one-shot", () => {
    const df = read("docker/Dockerfile.migrate");
    assert.match(df, /CMD \["node", "dist\/migrate\.js"\]/);
    const compose = read("docker/packaging/docker-compose.yml");
    assert.match(compose, /service_completed_successfully/);
  });

  it("server never auto-migrates and supports START_WORKERS", () => {
    const server = read("apps/api/src/server.ts");
    assert.match(server, /parseStartWorkers|START_WORKERS/);
    assert.match(server, /migrations/i);
    assert.doesNotMatch(server, /from ["'].*migrate/);
    assert.match(server, /SIGTERM/);
    assert.match(server, /process\.exit\(1\)/);
  });

  it("readiness drains without secrets", () => {
    const ready = read("apps/api/src/routes/ready.ts");
    assert.match(ready, /isProcessReady/);
    assert.match(ready, /draining_or_starting/);
    assert.match(ready, /Never include connection strings/i);
  });
});
