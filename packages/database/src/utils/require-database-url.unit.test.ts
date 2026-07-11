import { describe, expect, it } from "vitest";
import { MissingDatabaseUrlError, requireDatabaseUrl } from "./require-database-url.js";

describe("requireDatabaseUrl (drizzle fail-closed)", () => {
  it("returns trimmed DATABASE_URL when present", () => {
    const url = requireDatabaseUrl({
      DATABASE_URL: "  postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint  ",
    });
    expect(url).toBe("postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint");
  });

  it("fails closed when DATABASE_URL is missing", () => {
    expect(() => requireDatabaseUrl({})).toThrow(MissingDatabaseUrlError);
    expect(() => requireDatabaseUrl({ DATABASE_URL: "" })).toThrow(/DATABASE_URL is required/);
    expect(() => requireDatabaseUrl({ DATABASE_URL: "   " })).toThrow(/no silent default/i);
  });

  it("does not hard-code a localhost fallback", () => {
    try {
      requireDatabaseUrl({});
      expect.unreachable();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toMatch(/127\.0\.0\.1/);
      expect(message).not.toMatch(/agentlint:agentlint@/);
    }
  });
});
