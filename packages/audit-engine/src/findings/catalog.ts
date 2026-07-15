import type { FindingCategory, Severity } from "@agentlint/shared";

export type FindingTemplate = {
  checkId: string;
  category: FindingCategory;
  severity: Severity;
  title: string;
  summary: string;
  remediation: string;
  defaultPenalty: number;
  maxPenalty: number;
  confidence: "high" | "medium" | "low";
};

/**
 * Central catalog of deterministic finding templates (PRD §12.4 defaults where applicable).
 * Check IDs are versioned and stable.
 */
export const FINDING_CATALOG: Record<string, FindingTemplate> = {
  "http.reachable.v1": {
    checkId: "http.reachable.v1",
    category: "reliability",
    severity: "critical",
    title: "Target unreachable",
    summary: "The endpoint did not return a usable HTTP response within the audit deadline.",
    remediation:
      "Ensure the public endpoint is reachable over HTTPS on port 443 and responds within 15s.",
    defaultPenalty: 60,
    maxPenalty: 60,
    confidence: "high",
  },
  "transport.https.enabled.v1": {
    checkId: "transport.https.enabled.v1",
    category: "security_hygiene",
    severity: "high",
    title: "HTTPS not used",
    summary: "The target URL does not use HTTPS.",
    remediation: "Serve the API exclusively over HTTPS with a valid certificate.",
    defaultPenalty: 20,
    maxPenalty: 25,
    confidence: "high",
  },
  "transport.redirect.https_downgrade.v1": {
    checkId: "transport.redirect.https_downgrade.v1",
    category: "security_hygiene",
    severity: "critical",
    title: "HTTPS downgrade redirect",
    summary: "A redirect chain moved from HTTPS to HTTP.",
    remediation: "Never redirect secure traffic to plain HTTP. Keep the entire chain on HTTPS.",
    defaultPenalty: 25,
    maxPenalty: 30,
    confidence: "high",
  },
  "http.content_type.present.v1": {
    checkId: "http.content_type.present.v1",
    category: "api_correctness",
    severity: "medium",
    title: "Missing Content-Type",
    summary: "One or more samples lacked a Content-Type response header.",
    remediation: "Always set an accurate Content-Type (for example application/json).",
    defaultPenalty: 5,
    maxPenalty: 8,
    confidence: "high",
  },
  "http.content_type.match.v1": {
    checkId: "http.content_type.match.v1",
    category: "api_correctness",
    severity: "high",
    title: "Content-Type does not match body",
    summary: "Declared Content-Type is inconsistent with the parsed response body.",
    remediation: "Align Content-Type with the actual payload (JSON vs HTML/text).",
    defaultPenalty: 15,
    maxPenalty: 15,
    confidence: "high",
  },
  "http.status.consistent.v1": {
    checkId: "http.status.consistent.v1",
    category: "reliability",
    severity: "medium",
    title: "Inconsistent status across samples",
    summary: "Repeated samples returned different HTTP status codes.",
    remediation: "Ensure read endpoints return stable status codes under normal load.",
    defaultPenalty: 8,
    maxPenalty: 10,
    confidence: "high",
  },
  "response.json.valid.v1": {
    checkId: "response.json.valid.v1",
    category: "api_correctness",
    severity: "high",
    title: "Invalid JSON when JSON expected",
    summary: "Content-Type indicated JSON but the body could not be parsed as JSON.",
    remediation: "Return valid JSON and set Content-Type: application/json.",
    defaultPenalty: 15,
    maxPenalty: 15,
    confidence: "high",
  },
  "response.shape.consistent.v1": {
    checkId: "response.shape.consistent.v1",
    category: "api_correctness",
    severity: "medium",
    title: "Inconsistent response shape",
    summary: "Root response shape or top-level keys changed across samples.",
    remediation: "Keep response envelopes stable across identical requests.",
    defaultPenalty: 8,
    maxPenalty: 10,
    confidence: "medium",
  },
  "response.error.machine_readable.v1": {
    checkId: "response.error.machine_readable.v1",
    category: "agent_usability",
    severity: "low",
    title: "Error response not machine-readable",
    summary: "Error status responses lack a structured error envelope agents can parse.",
    remediation: "Return JSON errors with stable code/message fields.",
    defaultPenalty: 3,
    maxPenalty: 5,
    confidence: "medium",
  },
  "security.secret_pattern.v1": {
    checkId: "security.secret_pattern.v1",
    category: "security_hygiene",
    severity: "critical",
    title: "Likely secret exposure in response",
    summary: "Bounded pattern matching detected secret-like material in a response sample.",
    remediation: "Remove secrets from API responses. Rotate any exposed credentials immediately.",
    defaultPenalty: 30,
    maxPenalty: 30,
    confidence: "high",
  },
  "security.stack_trace.v1": {
    checkId: "security.stack_trace.v1",
    category: "security_hygiene",
    severity: "high",
    title: "Stack trace or debug detail exposed",
    summary: "Response body contains stack-trace or debug signatures.",
    remediation: "Disable debug pages in production and return generic error payloads.",
    defaultPenalty: 15,
    maxPenalty: 15,
    confidence: "high",
  },
  "security.internal_path.v1": {
    checkId: "security.internal_path.v1",
    category: "security_hygiene",
    severity: "medium",
    title: "Internal path exposure",
    summary: "Response body appears to contain filesystem or internal host paths.",
    remediation: "Redact internal paths from client-facing error messages.",
    defaultPenalty: 8,
    maxPenalty: 12,
    confidence: "medium",
  },
  "security.headers.v1": {
    checkId: "security.headers.v1",
    category: "security_hygiene",
    severity: "low",
    title: "Missing recommended security headers",
    summary: "Common security hygiene headers were not observed on responses.",
    remediation: "Consider HSTS and X-Content-Type-Options for browser-facing surfaces.",
    defaultPenalty: 2,
    maxPenalty: 3,
    confidence: "medium",
  },
  "observability.request_id.v1": {
    checkId: "observability.request_id.v1",
    category: "agent_usability",
    severity: "info",
    title: "No request correlation id observed",
    summary: "Responses did not include an x-request-id or similar correlation header.",
    remediation: "Return a stable request/correlation id header for agent debugging.",
    defaultPenalty: 0,
    maxPenalty: 1,
    confidence: "medium",
  },
  "docs.openapi.hint.v1": {
    checkId: "docs.openapi.hint.v1",
    category: "marketplace_readiness",
    severity: "low",
    title: "No machine-readable API descriptor detected",
    summary: "Samples did not reveal OpenAPI/Swagger-like machine-readable documentation.",
    remediation: "Publish OpenAPI (JSON) and link it from the service for agent discovery.",
    defaultPenalty: 5,
    maxPenalty: 8,
    confidence: "low",
  },
  "reliability.latency.v1": {
    checkId: "reliability.latency.v1",
    category: "reliability",
    severity: "medium",
    title: "Elevated response latency",
    summary: "Median sample latency exceeded the soft readiness threshold.",
    remediation: "Optimize cold starts and keep typical responses under a few seconds.",
    defaultPenalty: 5,
    maxPenalty: 10,
    confidence: "medium",
  },
  "http.status.success.v1": {
    checkId: "http.status.success.v1",
    category: "reliability",
    severity: "high",
    // Default catalog title; checks override with status-specific visitor copy.
    title: "Non-success HTTP status",
    summary: "Primary samples did not return a 2xx success status.",
    remediation: "Ensure the audited health/capability endpoint returns 2xx for healthy service.",
    defaultPenalty: 15,
    maxPenalty: 25,
    confidence: "high",
  },
};

export function getTemplate(checkId: string): FindingTemplate | undefined {
  return FINDING_CATALOG[checkId];
}
