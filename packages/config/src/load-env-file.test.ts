import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyEnvValues, findMonorepoRoot, loadRootEnvFile, parseDotEnv } from "./load-env-file.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "agentlint-env-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("parseDotEnv", () => {
  it("parses keys, quoted values, export prefix, and ignores comments", () => {
    const parsed = parseDotEnv(`
# comment
DATABASE_URL=postgresql://agentlint:agentlint@localhost:5432/agentlint
REDIS_URL="redis://localhost:6379"
export PORT=4000
EMPTY=
invalid line
1BAD=nope
`);

    expect(parsed.DATABASE_URL).toBe("postgresql://agentlint:agentlint@localhost:5432/agentlint");
    expect(parsed.REDIS_URL).toBe("redis://localhost:6379");
    expect(parsed.PORT).toBe("4000");
    expect(parsed.EMPTY).toBe("");
    expect(parsed["1BAD"]).toBeUndefined();
  });
});

describe("applyEnvValues", () => {
  it("does not override existing keys by default", () => {
    const target: NodeJS.ProcessEnv = {
      DATABASE_URL: "from-hosting",
    };

    const applied = applyEnvValues(
      {
        DATABASE_URL: "from-file",
        REDIS_URL: "redis://localhost:6379",
      },
      target,
    );

    expect(target.DATABASE_URL).toBe("from-hosting");
    expect(target.REDIS_URL).toBe("redis://localhost:6379");
    expect(applied).toEqual(["REDIS_URL"]);
  });

  it("overrides when override option is true", () => {
    const target: NodeJS.ProcessEnv = {
      DATABASE_URL: "from-hosting",
    };

    applyEnvValues({ DATABASE_URL: "from-file" }, target, { override: true });
    expect(target.DATABASE_URL).toBe("from-file");
  });
});

describe("findMonorepoRoot / loadRootEnvFile", () => {
  it("finds monorepo root via pnpm-workspace.yaml", () => {
    const root = makeTempDir();
    const nested = join(root, "apps", "api");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");

    expect(findMonorepoRoot(nested)).toBe(root);
  });

  it("loads repository-root .env into a target env map", () => {
    const root = makeTempDir();
    const nested = join(root, "apps", "api");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");
    writeFileSync(
      join(root, ".env"),
      [
        "DATABASE_URL=postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint",
        "REDIS_URL=redis://127.0.0.1:6379",
        "PORT=4000",
      ].join("\n"),
    );

    const target: NodeJS.ProcessEnv = {};
    const result = loadRootEnvFile({ startDir: nested, env: target });

    expect(result.loaded).toBe(true);
    expect(result.reason).toBe("loaded");
    expect(result.path).toBe(join(root, ".env"));
    expect(result.appliedKeys).toEqual(
      expect.arrayContaining(["DATABASE_URL", "REDIS_URL", "PORT"]),
    );
    expect(target.DATABASE_URL).toContain("postgresql://");
    expect(target.REDIS_URL).toBe("redis://127.0.0.1:6379");
    expect(target.PORT).toBe("4000");
  });

  it("no-ops when .env is missing (production-like)", () => {
    const root = makeTempDir();
    const nested = join(root, "apps", "api");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");

    const target: NodeJS.ProcessEnv = {
      DATABASE_URL: "postgresql://from-host/db",
      REDIS_URL: "redis://from-host:6379",
    };
    const result = loadRootEnvFile({ startDir: nested, env: target });

    expect(result.loaded).toBe(false);
    expect(result.reason).toBe("file_missing");
    expect(target.DATABASE_URL).toBe("postgresql://from-host/db");
    expect(target.REDIS_URL).toBe("redis://from-host:6379");
  });

  it("proves loadApiEnv succeeds after root .env load (local config path)", async () => {
    const { loadApiEnv } = await import("./env.js");
    const root = makeTempDir();
    const nested = join(root, "apps", "api");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");
    writeFileSync(
      join(root, ".env"),
      [
        "NODE_ENV=development",
        "DATABASE_URL=postgresql://agentlint:agentlint@localhost:5432/agentlint",
        "REDIS_URL=redis://localhost:6379",
        "PERSISTENCE_HASH_SECRET=agentlint-local-dev-persistence-hash-secret",
        "LOG_LEVEL=silent",
      ].join("\n"),
    );

    const target: NodeJS.ProcessEnv = {};
    const loaded = loadRootEnvFile({ startDir: nested, env: target });
    expect(loaded.loaded).toBe(true);

    const env = loadApiEnv(target);
    expect(env.DATABASE_URL).toContain("postgresql://");
    expect(env.REDIS_URL).toContain("redis://");
    expect(env.PORT).toBe(4000);
    expect(env.PERSISTENCE_HASH_SECRET).toBe("agentlint-local-dev-persistence-hash-secret");
  });
});
