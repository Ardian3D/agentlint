/**
 * Browser / server client for public AgentLint API.
 * Never logs raw URLs with query strings or full share tokens.
 */

import type { PublicAuditStatusView, PublicReportView } from "@agentlint/shared";

export type CreateAuditRequest = {
  targetUrl: string;
  serviceName?: string;
  serviceDescription?: string;
  reportVisibility?: "unlisted" | "public";
};

export type CreateAuditResponse = {
  data: {
    publicHandle: string;
    status: "processing" | "completed" | "failed" | "rejected" | "timed_out";
    auditStatus: string;
    target: { displayUrl: string; hostname: string };
    statusUrl: string;
    reportUrl: string;
    created: boolean;
  };
  meta: { requestId: string };
};

export type ApiErrorBody = {
  error: { code: string; message: string; details?: unknown };
  meta: { requestId: string };
};

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown = null,
    public retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

function apiBase(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") || "http://localhost:4000";
}

export function getApiBaseUrl(): string {
  return apiBase();
}

async function parseJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function createAudit(
  body: CreateAuditRequest,
  options: { idempotencyKey?: string } = {},
): Promise<CreateAuditResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  const res = await fetch(`${apiBase()}/api/v1/audits`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const json = (await parseJson(res)) as CreateAuditResponse | ApiErrorBody | null;
  if (!res.ok) {
    const err = json && "error" in json ? json.error : null;
    const retryHeader = res.headers.get("Retry-After");
    throw new ApiClientError(
      res.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "Could not start audit.",
      err?.details ?? null,
      retryHeader ? Number(retryHeader) : undefined,
    );
  }
  return json as CreateAuditResponse;
}

export type PaidAuditChallengeDetails = {
  x402Version: number;
  accepts: unknown[];
  resource: string;
  testnet: true;
  networkLabel: string;
  assetSymbol: string;
  amountDisplay: string;
  recipientSummary: string;
  expiresAt: string;
  requirementId: string;
};

/**
 * Paid A2MCP path (PRD §23.5). Unpaid → 402 with challenge details.
 * Never send client price/asset/recipient overrides.
 * paymentSignatureHeader is the official PAYMENT-SIGNATURE value (opaque to UI).
 */
export async function createPaidAudit(
  body: CreateAuditRequest,
  options: { idempotencyKey?: string; paymentSignatureHeader?: string } = {},
): Promise<CreateAuditResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }
  if (options.paymentSignatureHeader) {
    headers["PAYMENT-SIGNATURE"] = options.paymentSignatureHeader;
  }

  const res = await fetch(`${apiBase()}/asp/v1/audit`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const json = (await parseJson(res)) as CreateAuditResponse | ApiErrorBody | null;
  if (!res.ok) {
    const err = json && "error" in json ? json.error : null;
    const retryHeader = res.headers.get("Retry-After");
    throw new ApiClientError(
      res.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "Could not start paid audit.",
      err?.details ?? null,
      retryHeader ? Number(retryHeader) : undefined,
    );
  }
  return json as CreateAuditResponse;
}

export async function fetchAuditStatus(publicHandle: string): Promise<PublicAuditStatusView> {
  const res = await fetch(`${apiBase()}/api/v1/audits/${encodeURIComponent(publicHandle)}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  const json = (await parseJson(res)) as { data: PublicAuditStatusView } | ApiErrorBody | null;
  if (!res.ok) {
    const err = json && "error" in json ? json.error : null;
    throw new ApiClientError(
      res.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "Could not load audit status.",
    );
  }
  return (json as { data: PublicAuditStatusView }).data;
}

export async function fetchPublicReport(publicHandle: string): Promise<PublicReportView> {
  const res = await fetch(`${apiBase()}/api/v1/reports/${encodeURIComponent(publicHandle)}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  const json = (await parseJson(res)) as { data: PublicReportView } | ApiErrorBody | null;
  if (!res.ok) {
    const err = json && "error" in json ? json.error : null;
    throw new ApiClientError(
      res.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "Could not load report.",
    );
  }
  return (json as { data: PublicReportView }).data;
}
