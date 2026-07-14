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

export type PaymentChallengeDetails = {
  testnet: true;
  networkLabel: string;
  assetSymbol: string;
  amountDisplay: string;
  recipientSummary: string;
  expiresAt: string;
  requirementId: string;
  accepts?: Array<{
    scheme: "exact";
    network: string;
    maxAmountRequired: string;
    asset: string;
    payTo: string;
    resource: string;
    description: string;
    mimeType: string;
    maxTimeoutSeconds: number;
    extra?: Record<string, unknown>;
  }>;
  resource?: string;
};

/** @deprecated use PaymentChallengeDetails */
export type PaidAuditChallengeDetails = PaymentChallengeDetails;

/**
 * Paid A2MCP path (PRD §23.5). Unpaid → 402 with challenge details.
 * Never send client price/asset/recipient overrides.
 * paymentSignatureHeader is the official PAYMENT-SIGNATURE value (opaque to UI).
 * Never logs the signature header.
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

  const json = (await parseJson(res)) as
    (CreateAuditResponse & { meta?: { paymentStatus?: string } }) | ApiErrorBody | null;

  // Settlement pending returns 202 with error body (no publicHandle).
  // details.requirementId (opaque) is safe for client status restoration polls.
  if (
    res.status === 202 &&
    json &&
    "error" in json &&
    (json as ApiErrorBody).error?.code === "PAYMENT_SETTLEMENT_PENDING"
  ) {
    const err = (json as ApiErrorBody).error;
    throw new ApiClientError(
      202,
      err.code,
      err.message || "Payment is still being confirmed. Do not pay again.",
      err.details ?? null,
    );
  }

  // Paid success also uses 202 (enqueue accepted) with data.publicHandle.
  if (res.ok || (res.status === 202 && json && "data" in json)) {
    return json as CreateAuditResponse;
  }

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

/** Safe settled payment proof — server-built explorer URL only. */
export type PublicPaymentProofResponse = {
  schemaVersion: "payment-proof-v1";
  status: "settled";
  networkLabel: string;
  testnet: true;
  assetSymbol: string;
  amountDisplay: string;
  recipientSummary: string;
  txHashDisplay: string | null;
  explorerUrl: string | null;
};

/** Safe public payment status — no internal IDs, signatures, or raw payment data. */
export type PublicPaymentStatusResponse = {
  schemaVersion: "payment-status-v1";
  requirementStatus: string;
  paymentStatus: string;
  testnet: true;
  safeErrorCode: string | null;
  settlementPending: boolean;
  auditReady: boolean;
  publicHandle: string | null;
  /** Relative `/audits/<handle>` when audit is queryable. */
  statusUrl: string | null;
  /** Relative `/reports/<handle>` only when report is ready. */
  reportUrl: string | null;
  auditStatus: string | null;
  /** Product-facing audit status alias (same safe enum as auditStatus when present). */
  auditProductStatus?: string | null;
  /** Settled-only; null when not settled or tx not yet available. */
  paymentProof?: PublicPaymentProofResponse | null;
};

/**
 * Poll server-authoritative payment status after settlement_pending.
 * Never sends PAYMENT-SIGNATURE. Never triggers settle or a new challenge.
 */
export async function fetchPaymentStatus(
  requirementId: string,
): Promise<PublicPaymentStatusResponse> {
  const res = await fetch(
    `${apiBase()}/asp/v1/payments/${encodeURIComponent(requirementId)}/status`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    },
  );
  const json = (await parseJson(res)) as
    { data: PublicPaymentStatusResponse } | ApiErrorBody | null;
  if (!res.ok) {
    const err = json && "error" in json ? json.error : null;
    throw new ApiClientError(
      res.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "Could not load payment status.",
    );
  }
  return (json as { data: PublicPaymentStatusResponse }).data;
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
