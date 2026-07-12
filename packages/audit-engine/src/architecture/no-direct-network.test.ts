import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcRoot = join(fileURLToPath(new URL("..", import.meta.url)));

/** Phase 3 safe transport + tests may use low-level networking. */
const ALLOW_NETWORK_PATH_PREFIXES = [
  join("safe-http", "pinned-transport"),
  join("safe-http", "bounded-response-reader"),
  join("safe-http", "safe-http-client"),
  join("safe-http", "safe-http-client-impl"),
  join("safe-http", "testing"),
  join("target-guard", "dns-resolver"),
  join("architecture", "no-direct-network.test"),
];

const FORBIDDEN = [
  /\bfetch\s*\(/,
  /\bfrom\s+["']axios["']/,
  /\brequire\s*\(\s*["']axios["']/,
  /\bfrom\s+["']undici["']/,
  /\brequire\s*\(\s*["']undici["']/,
  /\bfrom\s+["']node:http["']/,
  /\bfrom\s+["']http["']/,
  /\bfrom\s+["']node:https["']/,
  /\bfrom\s+["']https["']/,
  /\bfrom\s+["']node:net["']/,
  /\bfrom\s+["']net["']/,
  /\bfrom\s+["']node:tls["']/,
  /\bfrom\s+["']tls["']/,
  /\bdns\.lookup\b/,
  /\bdns\.resolve\b/,
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name === "node_modules" || name === "dist") continue;
      walk(p, out);
    } else if (name.endsWith(".ts") && !name.endsWith(".d.ts")) {
      out.push(p);
    }
  }
  return out;
}

function isAllowed(file: string): boolean {
  const rel = relative(srcRoot, file);
  return ALLOW_NETWORK_PATH_PREFIXES.some(
    (prefix) =>
      rel === `${prefix}.ts` ||
      rel.startsWith(prefix + "\\") ||
      rel.startsWith(prefix + "/") ||
      rel.includes(prefix),
  );
}

describe("architecture: no direct network in deterministic engine", () => {
  it("forbids raw network APIs outside Phase 3 safe transport", () => {
    const files = walk(srcRoot);
    const violations: string[] = [];

    for (const file of files) {
      if (isAllowed(file)) continue;
      // Phase 3 target-guard / openapi / logging allowed partially — only engine path forbidden for node:http
      const rel = relative(srcRoot, file).replace(/\\/g, "/");
      if (
        rel.startsWith("target-guard/") ||
        rel.startsWith("openapi/") ||
        rel.startsWith("logging/") ||
        rel.startsWith("safe-http/") ||
        rel.startsWith("architecture/") ||
        rel.startsWith("testing/") ||
        rel.startsWith("cli/") ||
        rel.startsWith("fixtures/")
      ) {
        continue;
      }

      const text = readFileSync(file, "utf8");
      for (const pattern of FORBIDDEN) {
        if (pattern.test(text)) {
          violations.push(`${rel} matches ${pattern}`);
        }
      }
    }

    expect(violations, violations.join("\n")).toEqual([]);
  });

  it("engine modules import createSafeHttpClient from public factory path only", () => {
    const execPath = join(srcRoot, "sampling", "execute-sample.ts");
    const text = readFileSync(execPath, "utf8");
    expect(text).toMatch(/createSafeHttpClient/);
    expect(text).not.toMatch(/createSafeHttpClientForTests/);
    expect(text).not.toMatch(/from ["']node:http["']/);
  });
});
