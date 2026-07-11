import { describe, expect, it } from "vitest";
import { getRequiredConfigStatus, loadApiEnv, loadWebPublicEnv } from "./env.js";
import { LOCAL_DEV_PERSISTENCE_HASH_SECRET } from "./persistence-hash-secret.js";

const baseEnv = {
  DATABASE_URL: "postgresql://agentlint:agentlint@localhost:5432/agentlint",
  REDIS_URL: "redis://localhost:6379",
  PORT: "4000",
};

describe("loadApiEnv", () => {
  it("parses a valid development configuration with explicit local secret", () => {
    const env = loadApiEnv({
      ...baseEnv,
      NODE_ENV: "development",
      PERSISTENCE_HASH_SECRET: LOCAL_DEV_PERSISTENCE_HASH_SECRET,
      LOG_LEVEL: "silent",
    });

    expect(env.PORT).toBe(4000);
    expect(env.X402_ENABLED).toBe(false);
    expect(env.DATABASE_URL).toContain("postgresql://");
    expect(env.PERSISTENCE_HASH_SECRET).toBe(LOCAL_DEV_PERSISTENCE_HASH_SECRET);
  });

  it("parses a valid test configuration with test secret", () => {
    const env = loadApiEnv({
      ...baseEnv,
      NODE_ENV: "test",
      PERSISTENCE_HASH_SECRET: "test-persistence-hash-secret",
    });
    expect(env.PERSISTENCE_HASH_SECRET).toBe("test-persistence-hash-secret");
  });

  it("rejects missing DATABASE_URL", () => {
    expect(() =>
      loadApiEnv({
        REDIS_URL: "redis://localhost:6379",
        PERSISTENCE_HASH_SECRET: "test-persistence-hash-secret",
        NODE_ENV: "test",
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it("fails in production without PERSISTENCE_HASH_SECRET", () => {
    expect(() =>
      loadApiEnv({
        ...baseEnv,
        NODE_ENV: "production",
      }),
    ).toThrow(/PERSISTENCE_HASH_SECRET|required in production/i);
  });

  it("rejects placeholder PERSISTENCE_HASH_SECRET in production", () => {
    expect(() =>
      loadApiEnv({
        ...baseEnv,
        NODE_ENV: "production",
        PERSISTENCE_HASH_SECRET: LOCAL_DEV_PERSISTENCE_HASH_SECRET,
      }),
    ).toThrow(/placeholder|development-only/i);
  });

  it("accepts a strong production PERSISTENCE_HASH_SECRET", () => {
    const secret = "production-persistence-hash-secret-min-32";
    expect(secret.length).toBeGreaterThanOrEqual(32);
    const env = loadApiEnv({
      ...baseEnv,
      NODE_ENV: "production",
      PERSISTENCE_HASH_SECRET: secret,
    });
    expect(env.PERSISTENCE_HASH_SECRET).toBe(secret);
  });
});

describe("loadWebPublicEnv", () => {
  it("applies defaults for public variables", () => {
    const env = loadWebPublicEnv({});
    expect(env.NEXT_PUBLIC_APP_NAME).toBe("AgentLint");
  });
});

describe("getRequiredConfigStatus", () => {
  it("reports ok when required runtime fields exist", () => {
    const status = getRequiredConfigStatus({
      DATABASE_URL: "postgresql://localhost/agentlint",
      REDIS_URL: "redis://localhost:6379",
      PORT: 4000,
      NODE_ENV: "test",
      PERSISTENCE_HASH_SECRET: "test-persistence-hash-secret",
    });
    expect(status.ok).toBe(true);
    expect(status.checks.some((c) => c.name === "PERSISTENCE_HASH_SECRET" && c.ok)).toBe(true);
  });

  it("reports not ok when production secret is missing", () => {
    const status = getRequiredConfigStatus({
      DATABASE_URL: "postgresql://localhost/agentlint",
      REDIS_URL: "redis://localhost:6379",
      PORT: 4000,
      NODE_ENV: "production",
      PERSISTENCE_HASH_SECRET: "",
    });
    expect(status.ok).toBe(false);
  });
});
