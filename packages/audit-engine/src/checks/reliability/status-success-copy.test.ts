import { describe, expect, it } from "vitest";
import { statusSuccess } from "./consistency.js";
import type { AuditCheckContext } from "../types.js";
import type { SampleResult } from "../../sampling/execute-sample.js";

function ctx(
  statusCode: number,
  redirectChain: SampleResult["redirectChain"] = [],
): AuditCheckContext {
  const sample: SampleResult = {
    sampleIndex: 0,
    purpose: "primary",
    url: "https://example.com/x",
    ok: true,
    statusCode,
    contentType: "application/json",
    responseBytes: 12,
    dnsMs: 1,
    totalMs: 20,
    redirectChain,
    errorCode: null,
    inspection: null,
    finalProtocol: "https:",
    peerAddress: "1.2.3.4",
  };
  return {
    targetUrl: sample.url,
    hostname: "example.com",
    normalizedUrl: sample.url,
    protocol: "https:",
    samples: [sample],
  };
}

describe("http.status.success.v1 status-specific copy", () => {
  it("uses 404-specific title not generic Non-success HTTP status", async () => {
    const result = await statusSuccess.run(ctx(404));
    expect(result.findings).toHaveLength(1);
    const f = result.findings[0]!;
    expect(f.title).toBe("Endpoint returned 404 Not Found");
    expect(f.title).not.toBe("Non-success HTTP status");
    expect(f.summary).toMatch(/404/);
    expect(f.remediation).toMatch(/path|publish|documentation/i);
    expect(f.evidence.some((e) => e.label === "statusCode" && e.value === "404")).toBe(true);
  });

  it("uses 500-specific title and remediation", async () => {
    const result = await statusSuccess.run(ctx(500));
    const f = result.findings[0]!;
    expect(f.title).toMatch(/500/);
    expect(f.remediation).toMatch(/server|health|machine-readable/i);
  });

  it("uses 401 authentication copy without recommending removal", async () => {
    const result = await statusSuccess.run(ctx(401));
    const f = result.findings[0]!;
    expect(f.title).toMatch(/authentication/i);
    // Explicitly discourages removing auth for score-gaming.
    expect(f.remediation).toMatch(/Do not remove authentication/i);
    expect(f.remediation).not.toMatch(/^Remove authentication/i);
  });

  it("records redirect hop evidence when present", async () => {
    const result = await statusSuccess.run(
      ctx(404, [{ url: "https://example.com/a", statusCode: 302 }]),
    );
    const f = result.findings[0]!;
    expect(f.evidence.some((e) => e.label === "initialStatus" && e.value === "302")).toBe(true);
    expect(f.evidence.some((e) => e.label === "redirectCount" && e.value === "1")).toBe(true);
  });

  it("emits no finding for 2xx", async () => {
    const result = await statusSuccess.run(ctx(200));
    expect(result.findings).toHaveLength(0);
  });
});
