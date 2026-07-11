import { describe, expect, it } from "vitest";
import { assertSafeTestDatabaseUrl } from "./test-database-safety.js";

describe("test database safety", () => {
  it("accepts agentlint_test on localhost", () => {
    const result = assertSafeTestDatabaseUrl(
      "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_test",
      { nodeEnv: "test" },
    );
    expect(result.ok).toBe(true);
  });

  it("rejects non-test database names", () => {
    const result = assertSafeTestDatabaseUrl(
      "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint",
      { nodeEnv: "test" },
    );
    expect(result.ok).toBe(false);
  });

  it("rejects production-like hosts", () => {
    const result = assertSafeTestDatabaseUrl("postgresql://u:p@db.neon.tech:5432/agentlint_test", {
      nodeEnv: "test",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects matching production URL", () => {
    const url = "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_test";
    const result = assertSafeTestDatabaseUrl(url, {
      nodeEnv: "test",
      productionDatabaseUrl: url,
    });
    expect(result.ok).toBe(false);
  });
});
