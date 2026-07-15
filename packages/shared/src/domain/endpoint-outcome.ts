/**
 * Deterministic endpoint outcome + readiness verdict presentation.
 * Pure mapping — does not change numeric score or grade.
 * AI must never own or mutate these fields.
 */

import {
  type EndpointOutcome,
  type ReadinessVerdict,
  type ScoreLabel,
  type Severity,
} from "./enums.js";

/** Minimal finding shape for legacy derivation (avoids circular import with json-schemas). */
export type OutcomeFindingEvidence = {
  label: string;
  value: string;
  redacted?: boolean;
};

export type OutcomeFindingLike = {
  checkId: string;
  severity?: Severity;
  evidence?: OutcomeFindingEvidence[];
};

/** Safe public presentation of endpoint outcome / readiness (product DTO). */
export type PublicEndpointOutcomeView = {
  endpointOutcome: EndpointOutcome;
  readinessVerdict: ReadinessVerdict;
  outcomeLabel: string;
  outcomeExplanation: string;
  httpStatusLabel: string | null;
  initialHttpStatus: number | null;
  finalHttpStatus: number | null;
  redirectCount: number;
  outcomeReasonCode: string;
  scoreLabel: ScoreLabel;
  scoreMeaning: string;
  /** True when fields were derived at read time from legacy snapshot evidence. */
  legacyDerived: boolean;
};

/** Optional fields stored on new report snapshots (report-v1 additive). */
export type ReportEndpointOutcomeFields = {
  endpointOutcome: EndpointOutcome;
  readinessVerdict: ReadinessVerdict;
  initialHttpStatus: number | null;
  finalHttpStatus: number | null;
  redirectCount: number;
  outcomeReasonCode: string;
};

export type EndpointOutcomeEvidence = {
  finalHttpStatus: number | null;
  initialHttpStatus: number | null;
  redirectCount: number;
  sampleOk: boolean;
  errorCode: string | null;
  /** Target-safety / guard rejection when no HTTP response. */
  rejectionCode?: string | null;
  findings?: OutcomeFindingLike[];
  /** Overall deterministic score (0–100) for ready vs ready_with_attention. */
  overallScore?: number | null;
};

const HTTP_STATUS_TEXT: Record<number, string> = {
  200: "OK",
  201: "Created",
  204: "No Content",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  410: "Gone",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

export function httpStatusText(code: number | null | undefined): string | null {
  if (code == null || !Number.isFinite(code)) return null;
  const known = HTTP_STATUS_TEXT[code];
  if (known) return `${code} ${known}`;
  if (code >= 200 && code < 300) return `${code} Success`;
  if (code >= 300 && code < 400) return `${code} Redirect`;
  if (code >= 400 && code < 500) return `${code} Client Error`;
  if (code >= 500 && code < 600) return `${code} Server Error`;
  return String(code);
}

function normalizeErrorCode(code: string | null | undefined): string {
  return (code ?? "").toUpperCase();
}

function isSafetyBlocked(code: string): boolean {
  return (
    code.includes("SSRF") ||
    code.includes("PRIVATE") ||
    code.includes("BLOCKED") ||
    code.includes("TARGET_SAFETY") ||
    code.includes("DISALLOWED") ||
    code.includes("DNS_REBIND") ||
    code.includes("METADATA") ||
    code.includes("IP_BLOCK") ||
    code === "TARGET_NOT_AVAILABLE"
  );
}

function classifyTransportFailure(
  errorCode: string | null,
  rejectionCode: string | null | undefined,
): { outcome: EndpointOutcome; reason: string } | null {
  const code = normalizeErrorCode(errorCode ?? rejectionCode);
  if (!code) return null;
  if (isSafetyBlocked(code)) {
    return { outcome: "safety_blocked", reason: code || "SAFETY_BLOCKED" };
  }
  if (code.includes("DNS") || code.includes("ENOTFOUND") || code.includes("EAI_AGAIN")) {
    return { outcome: "dns_failure", reason: code };
  }
  if (
    code.includes("TLS") ||
    code.includes("CERT") ||
    code.includes("SSL") ||
    code.includes("UNABLE_TO_VERIFY")
  ) {
    return { outcome: "tls_failure", reason: code };
  }
  if (
    code.includes("TIMEOUT") ||
    code.includes("ETIMEDOUT") ||
    code.includes("ABORT") ||
    code.includes("DEADLINE")
  ) {
    return { outcome: "timeout", reason: code };
  }
  if (
    code.includes("TOO_LARGE") ||
    code.includes("MAX_BYTES") ||
    code.includes("PAYLOAD") ||
    code.includes("OVERSIZED")
  ) {
    return { outcome: "response_too_large", reason: code };
  }
  if (
    code.includes("ECONNREFUSED") ||
    code.includes("ECONNRESET") ||
    code.includes("ENETUNREACH") ||
    code.includes("EHOSTUNREACH") ||
    code.includes("CONNECTION")
  ) {
    return { outcome: "connection_failure", reason: code };
  }
  if (code.includes("REDIRECT") && (code.includes("LOOP") || code.includes("MAX"))) {
    return { outcome: "redirect_attention", reason: code };
  }
  return null;
}

function outcomeFromHttpStatus(
  status: number,
  redirectCount: number,
): { outcome: EndpointOutcome; reason: string } {
  if (status >= 200 && status < 300) {
    if (redirectCount > 0) {
      return { outcome: "redirect_success", reason: `HTTP_${status}_AFTER_REDIRECT` };
    }
    return { outcome: "success", reason: `HTTP_${status}` };
  }
  if (status >= 300 && status < 400) {
    return { outcome: "redirect_attention", reason: `HTTP_${status}_REDIRECT_INCOMPLETE` };
  }
  if (status === 401) return { outcome: "authentication_required", reason: "HTTP_401" };
  if (status === 403) return { outcome: "forbidden", reason: "HTTP_403" };
  if (status === 404) return { outcome: "not_found", reason: "HTTP_404" };
  if (status === 410) return { outcome: "gone", reason: "HTTP_410" };
  if (status === 429) return { outcome: "rate_limited", reason: "HTTP_429" };
  if (status >= 400 && status < 500) return { outcome: "client_error", reason: `HTTP_${status}` };
  if (status >= 500 && status < 600) return { outcome: "server_error", reason: `HTTP_${status}` };
  return { outcome: "unknown", reason: `HTTP_${status}` };
}

function hasAttentionFindings(
  findings: EndpointOutcomeEvidence["findings"],
  overallScore: number | null | undefined,
): boolean {
  if (overallScore != null && overallScore < 90) return true;
  if (!findings) return false;
  return findings.some(
    (f) =>
      f.severity === "critical" ||
      f.severity === "high" ||
      f.checkId.startsWith("security.secret") ||
      f.checkId.startsWith("security.stack"),
  );
}

/**
 * Map trusted engine evidence → endpoint outcome + readiness verdict.
 * Deterministic; pure; AI-free.
 */
export function deriveEndpointOutcome(evidence: EndpointOutcomeEvidence): {
  endpointOutcome: EndpointOutcome;
  readinessVerdict: ReadinessVerdict;
  outcomeReasonCode: string;
  initialHttpStatus: number | null;
  finalHttpStatus: number | null;
  redirectCount: number;
} {
  const redirectCount = Math.max(0, Math.min(20, evidence.redirectCount || 0));
  const finalHttpStatus = evidence.finalHttpStatus;
  const initialHttpStatus =
    evidence.initialHttpStatus ??
    (redirectCount === 0 ? finalHttpStatus : evidence.initialHttpStatus);

  const transport = classifyTransportFailure(evidence.errorCode, evidence.rejectionCode);
  if (transport) {
    const verdict = verdictForOutcome(transport.outcome, evidence);
    return {
      endpointOutcome: transport.outcome,
      readinessVerdict: verdict,
      outcomeReasonCode: transport.reason,
      initialHttpStatus,
      finalHttpStatus,
      redirectCount,
    };
  }

  if (!evidence.sampleOk || finalHttpStatus == null) {
    const unreachableFinding = evidence.findings?.some((f) => f.checkId === "http.reachable.v1");
    const outcome: EndpointOutcome = unreachableFinding ? "unreachable" : "unknown";
    return {
      endpointOutcome: outcome,
      readinessVerdict: "not_ready",
      outcomeReasonCode: evidence.errorCode || "NO_HTTP_RESPONSE",
      initialHttpStatus,
      finalHttpStatus,
      redirectCount,
    };
  }

  const classified = outcomeFromHttpStatus(finalHttpStatus, redirectCount);
  return {
    endpointOutcome: classified.outcome,
    readinessVerdict: verdictForOutcome(classified.outcome, evidence),
    outcomeReasonCode: classified.reason,
    initialHttpStatus,
    finalHttpStatus,
    redirectCount,
  };
}

function verdictForOutcome(
  outcome: EndpointOutcome,
  evidence: EndpointOutcomeEvidence,
): ReadinessVerdict {
  switch (outcome) {
    case "success":
    case "redirect_success":
      return hasAttentionFindings(evidence.findings, evidence.overallScore)
        ? "ready_with_attention"
        : "ready";
    case "authentication_required":
    case "forbidden":
      return "protected";
    case "rate_limited":
    case "timeout":
      return "temporarily_unavailable";
    case "safety_blocked":
      return "blocked_for_safety";
    case "redirect_attention":
    case "not_found":
    case "gone":
    case "client_error":
    case "server_error":
    case "dns_failure":
    case "connection_failure":
    case "tls_failure":
    case "response_too_large":
    case "unreachable":
      return "not_ready";
    case "unknown":
    default:
      return "unknown";
  }
}

export function outcomePresentation(
  outcome: EndpointOutcome,
  finalHttpStatus: number | null,
): { outcomeLabel: string; outcomeExplanation: string; httpStatusLabel: string | null } {
  const statusLabel = httpStatusText(finalHttpStatus);
  switch (outcome) {
    case "success":
      return {
        outcomeLabel: statusLabel ?? "Success",
        outcomeExplanation: "The requested endpoint returned a successful response.",
        httpStatusLabel: statusLabel,
      };
    case "redirect_success":
      return {
        outcomeLabel: statusLabel ? `Redirect → ${statusLabel}` : "Redirect completed",
        outcomeExplanation:
          "The request followed a safe redirect chain and the final response was successful.",
        httpStatusLabel: statusLabel,
      };
    case "redirect_attention":
      return {
        outcomeLabel: statusLabel ?? "Redirect incomplete",
        outcomeExplanation:
          "Redirect behavior prevented a complete successful response (loop, hop limit, or incomplete chain).",
        httpStatusLabel: statusLabel,
      };
    case "authentication_required":
      return {
        outcomeLabel: statusLabel ?? "401 Authentication Required",
        outcomeExplanation:
          "This endpoint requires authentication. AgentLint assessed the observable response only.",
        httpStatusLabel: statusLabel,
      };
    case "forbidden":
      return {
        outcomeLabel: statusLabel ?? "403 Forbidden",
        outcomeExplanation:
          "Access was forbidden. The endpoint may require authorization or allowlisting.",
        httpStatusLabel: statusLabel,
      };
    case "not_found":
      return {
        outcomeLabel: statusLabel ?? "404 Not Found",
        outcomeExplanation: "The requested endpoint was not found.",
        httpStatusLabel: statusLabel,
      };
    case "gone":
      return {
        outcomeLabel: statusLabel ?? "410 Gone",
        outcomeExplanation: "The requested endpoint is no longer available.",
        httpStatusLabel: statusLabel,
      };
    case "rate_limited":
      return {
        outcomeLabel: statusLabel ?? "429 Too Many Requests",
        outcomeExplanation: "The endpoint is rate-limited.",
        httpStatusLabel: statusLabel,
      };
    case "client_error":
      return {
        outcomeLabel: statusLabel ?? "Client error",
        outcomeExplanation: "The endpoint returned a client error for the audited request.",
        httpStatusLabel: statusLabel,
      };
    case "server_error":
      return {
        outcomeLabel: statusLabel ?? "Server error",
        outcomeExplanation: "The endpoint returned a server error.",
        httpStatusLabel: statusLabel,
      };
    case "dns_failure":
      return {
        outcomeLabel: "DNS failure",
        outcomeExplanation: "The hostname could not be resolved during the audit.",
        httpStatusLabel: null,
      };
    case "connection_failure":
      return {
        outcomeLabel: "Connection failure",
        outcomeExplanation:
          "The endpoint could not be reached (connection refused or network error).",
        httpStatusLabel: null,
      };
    case "tls_failure":
      return {
        outcomeLabel: "TLS failure",
        outcomeExplanation: "TLS certificate validation failed for the target.",
        httpStatusLabel: null,
      };
    case "timeout":
      return {
        outcomeLabel: "Timeout",
        outcomeExplanation: "The endpoint did not respond within the safe audit time limit.",
        httpStatusLabel: null,
      };
    case "response_too_large":
      return {
        outcomeLabel: "Response too large",
        outcomeExplanation:
          "The response exceeded safe size limits and could not be fully audited.",
        httpStatusLabel: null,
      };
    case "safety_blocked":
      return {
        outcomeLabel: "Blocked for safety",
        outcomeExplanation:
          "The target was not audited because it failed AgentLint public-target safety policy.",
        httpStatusLabel: null,
      };
    case "unreachable":
      return {
        outcomeLabel: "Unreachable",
        outcomeExplanation: "No usable HTTP response was received from the endpoint.",
        httpStatusLabel: null,
      };
    case "unknown":
    default:
      return {
        outcomeLabel: "Outcome unknown",
        outcomeExplanation:
          "Insufficient evidence to classify endpoint availability. Re-audit for a full classification.",
        httpStatusLabel: statusLabel,
      };
  }
}

export function scoreLabelForVerdict(verdict: ReadinessVerdict): {
  scoreLabel: ScoreLabel;
  scoreMeaning: string;
} {
  switch (verdict) {
    case "ready":
    case "ready_with_attention":
      return {
        scoreLabel: "readiness_score",
        scoreMeaning:
          "Readiness score reflects deterministic response quality for an available endpoint.",
      };
    case "protected":
      return {
        scoreLabel: "response_hygiene",
        scoreMeaning:
          "Response hygiene describes the quality of the observed protected response — not full readiness without authentication context.",
      };
    case "temporarily_unavailable":
    case "not_ready":
    case "blocked_for_safety":
    case "unknown":
    default:
      return {
        scoreLabel: "response_hygiene",
        scoreMeaning:
          "Response hygiene describes the quality of the observed response behavior. It is not a claim that the endpoint is ready.",
      };
  }
}

export function readinessVerdictLabel(verdict: ReadinessVerdict): string {
  switch (verdict) {
    case "ready":
      return "Ready";
    case "ready_with_attention":
      return "Ready with attention";
    case "protected":
      return "Protected";
    case "temporarily_unavailable":
      return "Temporarily unavailable";
    case "not_ready":
      return "Not ready";
    case "blocked_for_safety":
      return "Blocked for safety";
    case "unknown":
    default:
      return "Unknown";
  }
}

/** Build public presentation block from derived or stored outcome fields. */
export function toPublicEndpointOutcomeView(
  derived: {
    endpointOutcome: EndpointOutcome;
    readinessVerdict: ReadinessVerdict;
    outcomeReasonCode: string;
    initialHttpStatus: number | null;
    finalHttpStatus: number | null;
    redirectCount: number;
  },
  options: { legacyDerived?: boolean } = {},
): PublicEndpointOutcomeView {
  const presentation = outcomePresentation(derived.endpointOutcome, derived.finalHttpStatus);
  const score = scoreLabelForVerdict(derived.readinessVerdict);
  return {
    endpointOutcome: derived.endpointOutcome,
    readinessVerdict: derived.readinessVerdict,
    outcomeLabel: presentation.outcomeLabel,
    outcomeExplanation: presentation.outcomeExplanation,
    httpStatusLabel: presentation.httpStatusLabel,
    initialHttpStatus: derived.initialHttpStatus,
    finalHttpStatus: derived.finalHttpStatus,
    redirectCount: derived.redirectCount,
    outcomeReasonCode: derived.outcomeReasonCode,
    scoreLabel: score.scoreLabel,
    scoreMeaning: score.scoreMeaning,
    legacyDerived: options.legacyDerived === true ? true : false,
  };
}

/**
 * Extract HTTP status from finding evidence (legacy snapshots without stored outcome).
 */
export function extractStatusFromFindings(findings: OutcomeFindingLike[]): number | null {
  for (const f of findings) {
    if (f.checkId !== "http.status.success.v1") continue;
    for (const e of f.evidence ?? []) {
      if (e.label === "statusCode") {
        const n = Number(e.value);
        if (Number.isFinite(n) && n >= 100 && n <= 599) return n;
      }
    }
  }
  return null;
}

/**
 * Derive public endpoint outcome from a completed report snapshot (new or legacy).
 * Does not mutate scores.
 */
export function derivePublicEndpointOutcomeFromSnapshot(snapshot: {
  overallScore: number;
  findings: OutcomeFindingLike[];
  endpointOutcome?: EndpointOutcome;
  readinessVerdict?: ReadinessVerdict;
  initialHttpStatus?: number | null;
  finalHttpStatus?: number | null;
  redirectCount?: number;
  outcomeReasonCode?: string;
}): PublicEndpointOutcomeView {
  if (
    snapshot.endpointOutcome &&
    snapshot.readinessVerdict &&
    snapshot.outcomeReasonCode &&
    snapshot.redirectCount != null
  ) {
    return toPublicEndpointOutcomeView(
      {
        endpointOutcome: snapshot.endpointOutcome,
        readinessVerdict: snapshot.readinessVerdict,
        outcomeReasonCode: snapshot.outcomeReasonCode,
        initialHttpStatus: snapshot.initialHttpStatus ?? null,
        finalHttpStatus: snapshot.finalHttpStatus ?? null,
        redirectCount: snapshot.redirectCount,
      },
      { legacyDerived: false },
    );
  }

  const fromFinding = extractStatusFromFindings(snapshot.findings);
  const unreachable = snapshot.findings.some((f) => f.checkId === "http.reachable.v1");
  const derived = deriveEndpointOutcome({
    finalHttpStatus: fromFinding,
    initialHttpStatus: fromFinding,
    redirectCount: 0,
    sampleOk: fromFinding != null,
    errorCode: unreachable ? "UNREACHABLE" : null,
    findings: snapshot.findings,
    overallScore: snapshot.overallScore,
  });

  // When we only have a success path with no non-success finding and no status evidence,
  // treat as success if score is high and no reachability finding (legacy healthy reports).
  if (derived.endpointOutcome === "unknown" && !unreachable && fromFinding == null) {
    const hasNonSuccess = snapshot.findings.some((f) => f.checkId === "http.status.success.v1");
    if (!hasNonSuccess) {
      const ready = deriveEndpointOutcome({
        finalHttpStatus: 200,
        initialHttpStatus: 200,
        redirectCount: 0,
        sampleOk: true,
        errorCode: null,
        findings: snapshot.findings,
        overallScore: snapshot.overallScore,
      });
      return toPublicEndpointOutcomeView(ready, { legacyDerived: true });
    }
  }

  return toPublicEndpointOutcomeView(derived, { legacyDerived: true });
}
