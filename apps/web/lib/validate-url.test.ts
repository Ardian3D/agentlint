import { describe, expect, it } from "vitest";
import { validateTargetUrlClient } from "./validate-url";

describe("validateTargetUrlClient", () => {
  it("requires a URL", () => {
    expect(validateTargetUrlClient("").ok).toBe(false);
  });

  it("accepts https URLs", () => {
    const r = validateTargetUrlClient("https://api.example.com/agent");
    expect(r.ok).toBe(true);
  });

  it("rejects credentials", () => {
    const r = validateTargetUrlClient("https://user:pass@example.com/");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("CREDENTIALS");
  });

  it("rejects non-http schemes", () => {
    const r = validateTargetUrlClient("ftp://example.com/");
    expect(r.ok).toBe(false);
  });

  it("rejects overly long input", () => {
    const r = validateTargetUrlClient(`https://example.com/${"a".repeat(3000)}`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("TOO_LONG");
  });
});
