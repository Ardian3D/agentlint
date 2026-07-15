import { describe, expect, it } from "vitest";
import {
  deriveEndpointOutcome,
  derivePublicEndpointOutcomeFromSnapshot,
  toPublicEndpointOutcomeView,
} from "./endpoint-outcome.js";

describe("deriveEndpointOutcome", () => {
  it("maps clean 200 to ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 200,
      initialHttpStatus: 200,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
      overallScore: 99,
      findings: [],
    });
    expect(d.endpointOutcome).toBe("success");
    expect(d.readinessVerdict).toBe("ready");
  });

  it("maps clean 404 to not_ready / not_found", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 404,
      initialHttpStatus: 404,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
      overallScore: 96,
      findings: [{ checkId: "http.status.success.v1", severity: "high" }],
    });
    expect(d.endpointOutcome).toBe("not_found");
    expect(d.readinessVerdict).toBe("not_ready");
    const view = toPublicEndpointOutcomeView(d);
    expect(view.scoreLabel).toBe("response_hygiene");
    expect(view.outcomeLabel).toMatch(/404/);
  });

  it("maps clean 500 to not_ready / server_error", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 500,
      initialHttpStatus: 500,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
      overallScore: 96,
    });
    expect(d.endpointOutcome).toBe("server_error");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps 401 to protected", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 401,
      initialHttpStatus: 401,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
    });
    expect(d.endpointOutcome).toBe("authentication_required");
    expect(d.readinessVerdict).toBe("protected");
  });

  it("maps 429 to temporarily_unavailable", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 429,
      initialHttpStatus: 429,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
    });
    expect(d.endpointOutcome).toBe("rate_limited");
    expect(d.readinessVerdict).toBe("temporarily_unavailable");
  });

  it("maps safe redirect to 200 as redirect_success", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 200,
      initialHttpStatus: 302,
      redirectCount: 1,
      sampleOk: true,
      errorCode: null,
      overallScore: 98,
    });
    expect(d.endpointOutcome).toBe("redirect_success");
    expect(d.readinessVerdict).toBe("ready");
  });

  it("maps TLS failure to not_ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: null,
      redirectCount: 0,
      sampleOk: false,
      errorCode: "TLS_CERT_ERROR",
    });
    expect(d.endpointOutcome).toBe("tls_failure");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps safety block to blocked_for_safety", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: null,
      redirectCount: 0,
      sampleOk: false,
      errorCode: null,
      rejectionCode: "SSRF_PRIVATE_IP",
    });
    expect(d.endpointOutcome).toBe("safety_blocked");
    expect(d.readinessVerdict).toBe("blocked_for_safety");
  });

  it("derives legacy snapshot from non-success finding status evidence", () => {
    const view = derivePublicEndpointOutcomeFromSnapshot({
      overallScore: 96,
      findings: [
        {
          checkId: "http.status.success.v1",
          severity: "high",
          evidence: [{ label: "statusCode", value: "404", redacted: false }],
        },
      ],
    });
    expect(view.endpointOutcome).toBe("not_found");
    expect(view.readinessVerdict).toBe("not_ready");
    expect(view.legacyDerived).toBe(true);
    expect(view.scoreLabel).toBe("response_hygiene");
  });

  it("does not claim ready for high hygiene 500", () => {
    const view = toPublicEndpointOutcomeView(
      deriveEndpointOutcome({
        finalHttpStatus: 500,
        initialHttpStatus: 500,
        redirectCount: 0,
        sampleOk: true,
        errorCode: null,
        overallScore: 96,
      }),
    );
    expect(view.readinessVerdict).toBe("not_ready");
    expect(view.scoreLabel).toBe("response_hygiene");
  });

  it("maps clean 204 No Content to ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 204,
      initialHttpStatus: 204,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
      overallScore: 99,
    });
    expect(d.endpointOutcome).toBe("success");
    expect(d.readinessVerdict).toBe("ready");
  });

  it("maps 403 to protected", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 403,
      initialHttpStatus: 403,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
    });
    expect(d.endpointOutcome).toBe("forbidden");
    expect(d.readinessVerdict).toBe("protected");
  });

  it("maps 410 to not_ready / gone", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 410,
      initialHttpStatus: 410,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
    });
    expect(d.endpointOutcome).toBe("gone");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps 503 to server_error / not_ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 503,
      initialHttpStatus: 503,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
    });
    expect(d.endpointOutcome).toBe("server_error");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps DNS failure to not_ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: null,
      redirectCount: 0,
      sampleOk: false,
      errorCode: "ENOTFOUND",
    });
    expect(d.endpointOutcome).toBe("dns_failure");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps connection refused to not_ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: null,
      redirectCount: 0,
      sampleOk: false,
      errorCode: "ECONNREFUSED",
    });
    expect(d.endpointOutcome).toBe("connection_failure");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps timeout to temporarily_unavailable", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: null,
      redirectCount: 0,
      sampleOk: false,
      errorCode: "ETIMEDOUT",
    });
    expect(d.endpointOutcome).toBe("timeout");
    expect(d.readinessVerdict).toBe("temporarily_unavailable");
  });

  it("maps oversized response to not_ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: null,
      redirectCount: 0,
      sampleOk: false,
      errorCode: "RESPONSE_TOO_LARGE",
    });
    expect(d.endpointOutcome).toBe("response_too_large");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps redirect loop to redirect_attention / not_ready", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: 302,
      redirectCount: 5,
      sampleOk: false,
      errorCode: "REDIRECT_LOOP",
    });
    expect(d.endpointOutcome).toBe("redirect_attention");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps redirect hop limit to redirect_attention", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: null,
      initialHttpStatus: 301,
      redirectCount: 10,
      sampleOk: false,
      errorCode: "REDIRECT_MAX_HOPS",
    });
    expect(d.endpointOutcome).toBe("redirect_attention");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps incomplete 3xx final status to redirect_attention", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 302,
      initialHttpStatus: 302,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
    });
    expect(d.endpointOutcome).toBe("redirect_attention");
    expect(d.readinessVerdict).toBe("not_ready");
  });

  it("maps ready_with_attention when high findings on 200", () => {
    const d = deriveEndpointOutcome({
      finalHttpStatus: 200,
      initialHttpStatus: 200,
      redirectCount: 0,
      sampleOk: true,
      errorCode: null,
      overallScore: 96,
      findings: [{ checkId: "security.secret_pattern.v1", severity: "critical" }],
    });
    expect(d.endpointOutcome).toBe("success");
    expect(d.readinessVerdict).toBe("ready_with_attention");
  });

  it("legacy healthy snapshot without status evidence falls back to ready", () => {
    const view = derivePublicEndpointOutcomeFromSnapshot({
      overallScore: 99,
      findings: [],
    });
    expect(view.endpointOutcome).toBe("success");
    expect(view.readinessVerdict).toBe("ready");
    expect(view.legacyDerived).toBe(true);
    expect(view.scoreLabel).toBe("readiness_score");
  });
});
