import { describe, expect, it } from "vitest";
import { buildEndpointOutcomeFromSamples } from "./endpoint-outcome-from-samples.js";
import type { SampleResult } from "../sampling/execute-sample.js";
import type { FindingDomain } from "@agentlint/shared";

function sample(partial: Partial<SampleResult> & Pick<SampleResult, "statusCode">): SampleResult {
  return {
    sampleIndex: 0,
    purpose: "primary",
    url: "https://example.com/x",
    ok: true,
    contentType: "application/json",
    responseBytes: 12,
    dnsMs: 1,
    totalMs: 20,
    redirectChain: [],
    errorCode: null,
    inspection: null,
    finalProtocol: "https:",
    peerAddress: "1.2.3.4",
    ...partial,
  };
}

const emptyFindings: FindingDomain[] = [];

describe("buildEndpointOutcomeFromSamples", () => {
  it("404 → not_found / not_ready with high score still not ready", () => {
    const fields = buildEndpointOutcomeFromSamples({
      samples: [sample({ statusCode: 404 })],
      findings: emptyFindings,
      overallScore: 96,
    });
    expect(fields.endpointOutcome).toBe("not_found");
    expect(fields.readinessVerdict).toBe("not_ready");
    expect(fields.finalHttpStatus).toBe(404);
  });

  it("500 → server_error", () => {
    const fields = buildEndpointOutcomeFromSamples({
      samples: [sample({ statusCode: 500 })],
      findings: emptyFindings,
      overallScore: 96,
    });
    expect(fields.endpointOutcome).toBe("server_error");
    expect(fields.readinessVerdict).toBe("not_ready");
  });

  it("redirect chain captures initial and final", () => {
    const fields = buildEndpointOutcomeFromSamples({
      samples: [
        sample({
          statusCode: 200,
          redirectChain: [{ url: "https://example.com/a", statusCode: 302 }],
        }),
      ],
      findings: emptyFindings,
      overallScore: 98,
    });
    expect(fields.endpointOutcome).toBe("redirect_success");
    expect(fields.redirectCount).toBe(1);
    expect(fields.initialHttpStatus).toBe(302);
    expect(fields.finalHttpStatus).toBe(200);
  });

  it("401 → authentication_required / protected", () => {
    const fields = buildEndpointOutcomeFromSamples({
      samples: [sample({ statusCode: 401 })],
      findings: emptyFindings,
      overallScore: 98,
    });
    expect(fields.endpointOutcome).toBe("authentication_required");
    expect(fields.readinessVerdict).toBe("protected");
  });

  it("429 → rate_limited / temporarily_unavailable", () => {
    const fields = buildEndpointOutcomeFromSamples({
      samples: [sample({ statusCode: 429 })],
      findings: emptyFindings,
      overallScore: 96,
    });
    expect(fields.endpointOutcome).toBe("rate_limited");
    expect(fields.readinessVerdict).toBe("temporarily_unavailable");
  });

  it("DNS failure sample maps not_ready", () => {
    const fields = buildEndpointOutcomeFromSamples({
      samples: [sample({ statusCode: null, ok: false, errorCode: "ENOTFOUND" })],
      findings: emptyFindings,
      overallScore: 40,
    });
    expect(fields.endpointOutcome).toBe("dns_failure");
    expect(fields.readinessVerdict).toBe("not_ready");
  });

  it("SSRF rejection maps blocked_for_safety", () => {
    const fields = buildEndpointOutcomeFromSamples({
      samples: [sample({ statusCode: null, ok: false, errorCode: null })],
      findings: emptyFindings,
      overallScore: 0,
      rejectionCode: "SSRF_PRIVATE_IP",
    });
    expect(fields.endpointOutcome).toBe("safety_blocked");
    expect(fields.readinessVerdict).toBe("blocked_for_safety");
  });
});
