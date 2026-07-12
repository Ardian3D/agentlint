import { describe, expect, it } from "vitest";
import { scanSecrets } from "./secret-scan.js";

describe("scanSecrets", () => {
  it("detects api key field patterns without returning values", () => {
    const body = Buffer.from(JSON.stringify({ api_key: "sk-this-is-not-a-real-secret-value-xx" }));
    const r = scanSecrets(body);
    expect(r.detected).toBe(true);
    expect(r.types.length).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toMatch(/sk-this-is-not/);
  });

  it("detects private key markers", () => {
    const r = scanSecrets("-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----");
    expect(r.detected).toBe(true);
    expect(r.types).toContain("private_key_marker");
  });

  it("is negative on benign json", () => {
    const r = scanSecrets(Buffer.from(JSON.stringify({ ok: true, service: "demo" })));
    expect(r.detected).toBe(false);
  });

  it("bounds input size (no throw on large body)", () => {
    const big = Buffer.alloc(200_000, 97);
    expect(() => scanSecrets(big)).not.toThrow();
  });
});
