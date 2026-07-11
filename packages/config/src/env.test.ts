import { describe, expect, it } from "vitest";
import { getRequiredConfigStatus, loadApiEnv, loadWebPublicEnv } from "./env.js";

describe("loadApiEnv", () => {
  it("parses a valid development configuration", () => {
    const env = loadApiEnv({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://agentlint:agentlint@localhost:5432/agentlint",
      REDIS_URL: "redis://localhost:6379",
      PORT: "4000",
    });

    expect(env.PORT).toBe(4000);
    expect(env.X402_ENABLED).toBe(false);
    expect(env.DATABASE_URL).toContain("postgresql://");
  });

  it("rejects missing DATABASE_URL", () => {
    expect(() =>
      loadApiEnv({
        REDIS_URL: "redis://localhost:6379",
      }),
    ).toThrow(/DATABASE_URL/);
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
    });
    expect(status.ok).toBe(true);
  });
});
