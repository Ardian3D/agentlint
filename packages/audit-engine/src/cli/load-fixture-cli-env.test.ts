import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadFixtureCliEnv } from "./load-fixture-cli-env.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "agentlint-fixture-cli-env-"));
  tempDirs.push(dir);
  return dir;
}

function makeMonorepoWithEnv(envLines: string[]): { root: string; packageDir: string } {
  const root = makeTempDir();
  const packageDir = join(root, "packages", "audit-engine");
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
  writeFileSync(join(root, ".env"), envLines.join("\n"));
  return { root, packageDir };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("loadFixtureCliEnv", () => {
  it("loads repository-root .env when startDir is a package (pnpm filter cwd)", () => {
    const { packageDir } = makeMonorepoWithEnv([
      "DATABASE_URL=postgresql://fixture-user:fixture-pass@127.0.0.1:5432/agentlint",
      "PERSISTENCE_HASH_SECRET=agentlint-local-dev-persistence-hash-secret",
      "NODE_ENV=development",
    ]);

    const target: NodeJS.ProcessEnv = {};
    const env = loadFixtureCliEnv({ startDir: packageDir, env: target });

    expect(env.DATABASE_URL).toBe(
      "postgresql://fixture-user:fixture-pass@127.0.0.1:5432/agentlint",
    );
    expect(env.PERSISTENCE_HASH_SECRET).toBe("agentlint-local-dev-persistence-hash-secret");
  });

  it("does not override existing process/hosting environment with .env values", () => {
    const { packageDir } = makeMonorepoWithEnv([
      "DATABASE_URL=postgresql://from-file:from-file@127.0.0.1:5432/from-file",
      "PERSISTENCE_HASH_SECRET=agentlint-local-dev-persistence-hash-secret",
      "NODE_ENV=development",
    ]);

    const hostingSecret = "hosting-process-env-secret-value-32chars!";
    const target: NodeJS.ProcessEnv = {
      DATABASE_URL: "postgresql://from-host:from-host@127.0.0.1:5432/from-host",
      PERSISTENCE_HASH_SECRET: hostingSecret,
      NODE_ENV: "development",
    };

    const env = loadFixtureCliEnv({ startDir: packageDir, env: target });

    expect(env.DATABASE_URL).toBe("postgresql://from-host:from-host@127.0.0.1:5432/from-host");
    expect(env.PERSISTENCE_HASH_SECRET).toBe(hostingSecret);
    expect(target.DATABASE_URL).toBe("postgresql://from-host:from-host@127.0.0.1:5432/from-host");
    expect(target.PERSISTENCE_HASH_SECRET).toBe(hostingSecret);
  });

  it("fails closed when DATABASE_URL is missing after env load", () => {
    const { packageDir } = makeMonorepoWithEnv([
      "PERSISTENCE_HASH_SECRET=agentlint-local-dev-persistence-hash-secret",
      "NODE_ENV=development",
    ]);

    const target: NodeJS.ProcessEnv = {};
    expect(() => loadFixtureCliEnv({ startDir: packageDir, env: target })).toThrow(
      /DATABASE_URL is required/,
    );
    expect(() => loadFixtureCliEnv({ startDir: packageDir, env: target })).toThrow(/audit:fixture/);
  });

  it("fails closed when PERSISTENCE_HASH_SECRET is missing after env load", () => {
    const { packageDir } = makeMonorepoWithEnv([
      "DATABASE_URL=postgresql://fixture-user:fixture-pass@127.0.0.1:5432/agentlint",
      "NODE_ENV=development",
    ]);

    const target: NodeJS.ProcessEnv = {};
    expect(() => loadFixtureCliEnv({ startDir: packageDir, env: target })).toThrow(
      /PERSISTENCE_HASH_SECRET is required for audit:fixture/,
    );
  });

  it("fails closed when PERSISTENCE_HASH_SECRET is empty / whitespace", () => {
    const root = makeTempDir();
    const packageDir = join(root, "packages", "audit-engine");
    mkdirSync(packageDir, { recursive: true });
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
    // No useful .env; env map has empty secret
    const target: NodeJS.ProcessEnv = {
      DATABASE_URL: "postgresql://fixture-user:fixture-pass@127.0.0.1:5432/agentlint",
      PERSISTENCE_HASH_SECRET: "   ",
      NODE_ENV: "development",
    };

    expect(() => loadFixtureCliEnv({ startDir: packageDir, env: target })).toThrow(
      /PERSISTENCE_HASH_SECRET is required for audit:fixture/,
    );
  });

  it("does not include secret or DATABASE_URL values in error messages", () => {
    const secretValue = "super-secret-value-must-not-leak-xyz";
    const dbUrl = "postgresql://user:password-must-not-leak@127.0.0.1:5432/agentlint";

    // Missing DATABASE_URL path
    try {
      loadFixtureCliEnv({
        startDir: makeTempDir(),
        env: {
          PERSISTENCE_HASH_SECRET: secretValue,
          NODE_ENV: "development",
        },
      });
      expect.unreachable();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain(secretValue);
      expect(message).not.toMatch(/password-must-not-leak/);
      expect(message).not.toMatch(/super-secret/);
    }

    // Missing secret path — error must not echo a prior secret if somehow present in message
    try {
      loadFixtureCliEnv({
        startDir: makeTempDir(),
        env: {
          DATABASE_URL: dbUrl,
          NODE_ENV: "development",
        },
      });
      expect.unreachable();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain(dbUrl);
      expect(message).not.toMatch(/password-must-not-leak/);
      expect(message).not.toContain(secretValue);
    }
  });

  it("does not hard-code a DATABASE_URL fallback", () => {
    const root = makeTempDir();
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");

    try {
      loadFixtureCliEnv({
        startDir: root,
        env: {
          PERSISTENCE_HASH_SECRET: "agentlint-local-dev-persistence-hash-secret",
          NODE_ENV: "development",
        },
      });
      expect.unreachable();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).toMatch(/DATABASE_URL is required/);
      expect(message).toMatch(/no silent default/i);
      expect(message).not.toMatch(/127\.0\.0\.1/);
      expect(message).not.toMatch(/agentlint:agentlint@/);
    }
  });
});
