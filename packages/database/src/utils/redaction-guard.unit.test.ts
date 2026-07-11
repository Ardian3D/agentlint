import { describe, expect, it } from "vitest";
import {
  assertEvidenceSafe,
  assertNoCredentialsInUrl,
  forceRedactEvidence,
  looksSensitive,
} from "./redaction-guard.js";

describe("redaction guard", () => {
  it("requires redacted flag and rejects unredacted secrets", () => {
    expect(() =>
      assertEvidenceSafe([{ label: "auth", value: "Bearer abcdefghijklmnop", redacted: false }]),
    ).toThrow(/sensitive/i);
    expect(assertEvidenceSafe([{ label: "status", value: "200", redacted: false }])).toHaveLength(
      1,
    );
  });

  it("detects credentials in URLs", () => {
    expect(looksSensitive("https://user:pass@example.com")).toBe(true);
    expect(() => assertNoCredentialsInUrl("https://user:secret@example.com/x")).toThrow();
    expect(() => assertNoCredentialsInUrl("https://example.com/x")).not.toThrow();
  });

  it("force-redacts sensitive evidence", () => {
    const result = forceRedactEvidence([
      { label: "leak", value: "password=supersecretvalue", redacted: false },
    ]);
    expect(result[0]?.redacted).toBe(true);
    expect(result[0]?.value).toBe("[redacted]");
  });
});
