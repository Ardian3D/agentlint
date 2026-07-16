/**
 * Unit tests for the free A2MCP marketplace audit service (POST /asp/v1/okx-audit).
 * Offline — fake create/status/report readers; no DB, Redis, or network.
 */

import { describe, expect, it } from "vitest";
import { parseTargetUrl, validateHostnamePolicy } from "@agentlint/audit-engine";
import type { PublicAuditStatusView, PublicReportView } from "@agentlint/shared";
import {
  OKX_MAX_COMPLETION_WAIT_MS,
  OKX_MIN_COMPLETION_WAIT_MS,
  OkxFreeAuditService,
  okxAuditBodySchema,
  resolveOkxCompletionWaitMs,
  type OkxFreeAuditServiceDeps,
} from "./okx-free-audit.js";
import { HttpError } from "../middleware/error-handler.js";
import type { Logger } from "../logger.js";

const HANDLE = "okx-unit-handle-abcdefgh12345678";
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NOW_ISO = "2026-01-01T00:00:00.000Z";

const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
} as unknown as Logger;

function statusView(overrides: Partial<PublicAuditStatusView> = {}): PublicAuditStatusView {
  return {
    schemaVersion: "public-audit-status-v1",
    publicHandle: HANDLE,
    status: "processing",
    auditStatus: "pending",
    target: { displayUrl: "https://example.com/", hostname: "example.com" },
    createdAt: NOW_ISO,
    completedAt: null,
    reportReady: false,
    errorCode: null,
    ...overrides,
  };
}

function reportView(overrides: Partial<PublicReportView> = {}): PublicReportView {
  return {
    schemaVersion: "public-report-v1",
    publicHandle: HANDLE,
    status: "completed",
    auditStatus: "completed",
    visibility: "unlisted",
    target: { displayUrl: "https://example.com/", hostname: "example.com" },
    score: {
      overall: 99,
      grade: "A",
      breakdown: {
        reliability: 30,
        apiCorrectness: 20,
        securityHygiene: 20,
        agentUsability: 15,
        marketplaceReadiness: 14,
        capsApplied: [],
        scoreVersion: "score-v1",
      },
      engineVersion: "audit-engine-v1",
      scoreVersion: "score-v1",
      deterministic: true,
      scoreLabel: "readiness_score",
      scoreMeaning: "Deterministic readiness score for the requested endpoint.",
    },
    findings: [],
    limitations: ["Passive public audit only."],
    samplingSummary: { sampleCount: 1, medianTotalMs: 10, p95TotalMs: 10 },
    endpointOutcome: {
      endpointOutcome: "success",
      readinessVerdict: "ready",
      outcomeLabel: "Endpoint reachable",
      outcomeExplanation: "The endpoint responded successfully.",
      httpStatusLabel: "200 OK",
      initialHttpStatus: 200,
      finalHttpStatus: 200,
      redirectCount: 0,
      outcomeReasonCode: "HTTP_200",
      scoreLabel: "readiness_score",
      scoreMeaning: "Deterministic readiness score for the requested endpoint.",
      legacyDerived: false,
    },
    ai: { status: "pending", label: "advisory_non_scoring" },
    createdAt: NOW_ISO,
    completedAt: NOW_ISO,
    errorCode: null,
    paymentProof: null,
    ...overrides,
  };
}

function makeService(opts: {
  statuses: Array<PublicAuditStatusView | Error>;
  report?: PublicReportView;
  completionWaitMs?: number;
  createAudit?: OkxFreeAuditServiceDeps["createAudit"];
}): { service: OkxFreeAuditService; createCalls: unknown[] } {
  const createCalls: unknown[] = [];
  let clock = 0;
  let statusIndex = 0;

  const service = new OkxFreeAuditService({
    createAudit:
      opts.createAudit ??
      (async (ctx) => {
        createCalls.push(ctx);
        return {
          statusCode: 202,
          body: {
            data: {
              publicHandle: HANDLE,
              status: "processing",
              auditStatus: "pending",
              target: { displayUrl: "https://example.com/", hostname: "example.com" },
              statusUrl: `https://web.example/audits/${HANDLE}`,
              reportUrl: `https://web.example/reports/${HANDLE}`,
              created: true,
            },
            meta: { requestId: ctx.requestId },
          },
          auditId: "11111111-2222-4333-8444-555555555555",
        };
      }),
    statusReader: {
      getByPublicHandle: async () => {
        const next = opts.statuses[Math.min(statusIndex, opts.statuses.length - 1)]!;
        statusIndex += 1;
        if (next instanceof Error) throw next;
        return next;
      },
    },
    reportReader: {
      getByPublicHandle: async () => {
        if (!opts.report) throw new Error("report not expected");
        return opts.report;
      },
    },
    webBaseUrl: "https://agentlint.aimlabs.web.id",
    logger: silentLogger,
    completionWaitMs: opts.completionWaitMs ?? 10_000,
    pollIntervalMs: 100,
    sleep: async () => {
      clock += 100;
    },
    now: () => clock,
  });

  return { service, createCalls };
}

const ctx = {
  body: { targetUrl: "https://example.com" },
  requestId: "req-okx-unit",
  req: { ip: "203.0.113.10", headers: {} },
};

describe("OkxFreeAuditService.runAudit", () => {
  it("returns the completed deterministic result with HTTP-200 shape", async () => {
    const { service, createCalls } = makeService({
      statuses: [
        statusView(),
        statusView({ status: "completed", auditStatus: "completed", reportReady: true }),
      ],
      report: reportView(),
    });

    const result = await service.runAudit(ctx);

    expect(result.status).toBe("completed");
    expect(result.service).toBe("AgentLint");
    expect(result.target).toEqual({ url: "https://example.com/", hostname: "example.com" });
    expect(result.result.score).toBe(99);
    expect(result.result.grade).toBe("A");
    expect(result.result.deterministic).toBe(true);
    expect(result.result.readinessVerdict).toBe("ready");
    expect(result.result.endpointOutcome?.finalHttpStatus).toBe(200);
    expect(result.result.findings).toEqual([]);
    expect(result.result.limitations.length).toBeGreaterThan(0);
    expect(result.result.publicHandle).toBe(HANDLE);
    expect(result.result.reportUrl).toBe(`https://agentlint.aimlabs.web.id/reports/${HANDLE}`);
    // AI is advisory and still pending — must not appear or block.
    expect(result.ai).toBeNull();
    // No internal UUIDs / payment / secret material on the wire.
    const wire = JSON.stringify(result);
    expect(wire).not.toMatch(UUID_RE);
    expect(wire).not.toMatch(/paymentProof|requirementId|OPERATOR_TOKEN|api[_-]?key/i);
    // The internal create call was made exactly once, without an idempotency key.
    expect(createCalls).toHaveLength(1);
    expect((createCalls[0] as { idempotencyKey?: string }).idempotencyKey).toBeUndefined();
  });

  it("includes AI advisory only when already completed", async () => {
    const { service } = makeService({
      statuses: [statusView({ status: "completed", auditStatus: "completed", reportReady: true })],
      report: reportView({
        ai: {
          status: "completed",
          label: "advisory_non_scoring",
          output: undefined,
        },
      }),
    });
    const result = await service.runAudit(ctx);
    expect(result.ai?.status).toBe("completed");
    expect(result.ai?.label).toBe("advisory_non_scoring");
  });

  it("keeps polling through transient status read errors until completion", async () => {
    const { service } = makeService({
      statuses: [
        new Error("transient read failure"),
        statusView({ status: "completed", auditStatus: "completed", reportReady: true }),
      ],
      report: reportView(),
    });
    const result = await service.runAudit(ctx);
    expect(result.result.score).toBe(99);
  });

  it("maps a rejected audit to a stable 403 TARGET_BLOCKED error", async () => {
    const { service } = makeService({
      statuses: [
        statusView({
          status: "rejected",
          auditStatus: "rejected",
          errorCode: "TARGET_HOST_NOT_ALLOWED",
        }),
      ],
    });
    await expect(service.runAudit(ctx)).rejects.toMatchObject({
      statusCode: 403,
      code: "TARGET_BLOCKED",
      details: { reason: "TARGET_HOST_NOT_ALLOWED" },
    });
  });

  it("maps a failed audit to a stable 502 AUDIT_FAILED error", async () => {
    const { service } = makeService({
      statuses: [
        statusView({ status: "failed", auditStatus: "failed", errorCode: "TARGET_UNREACHABLE" }),
      ],
    });
    await expect(service.runAudit(ctx)).rejects.toMatchObject({
      statusCode: 502,
      code: "AUDIT_FAILED",
      details: { reason: "TARGET_UNREACHABLE" },
    });
  });

  it("never forwards unsafe error codes into the public error details", async () => {
    const { service } = makeService({
      statuses: [
        statusView({
          status: "failed",
          auditStatus: "failed",
          errorCode: "stack: at /srv/app/main.js:1" as never,
        }),
      ],
    });
    await expect(service.runAudit(ctx)).rejects.toMatchObject({
      statusCode: 502,
      code: "AUDIT_FAILED",
      details: null,
    });
  });

  it("returns 504 AUDIT_TIMEOUT when the audit does not finish in the wait window", async () => {
    const { service } = makeService({
      statuses: [statusView()],
      completionWaitMs: 1_000,
    });
    await expect(service.runAudit(ctx)).rejects.toMatchObject({
      statusCode: 504,
      code: "AUDIT_TIMEOUT",
    });
  });

  it("rejects malformed bodies and unknown fields with 400 INVALID_REQUEST", async () => {
    const { service, createCalls } = makeService({ statuses: [statusView()] });
    for (const body of [
      undefined,
      null,
      {},
      { targetUrl: "" },
      { targetUrl: 42 },
      { targetUrl: "https://example.com", fixtureName: "x" },
      { targetUrl: "https://example.com", price: "0" },
    ]) {
      await expect(
        service.runAudit({ ...ctx, body }),
        `body: ${JSON.stringify(body)}`,
      ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_REQUEST" });
    }
    expect(createCalls).toHaveLength(0);
  });

  it("propagates create-path policy errors unchanged (validation reuse)", async () => {
    const { service } = makeService({
      statuses: [statusView()],
      createAudit: async () => {
        throw new HttpError(
          403,
          "TARGET_PRIVATE_NETWORK",
          "The target resolves to a private or reserved network address.",
        );
      },
    });
    await expect(service.runAudit(ctx)).rejects.toMatchObject({
      statusCode: 403,
      code: "TARGET_PRIVATE_NETWORK",
    });
  });
});

describe("resolveOkxCompletionWaitMs", () => {
  it("derives from AUDIT_MAX_TOTAL_MS with a pickup margin", () => {
    expect(resolveOkxCompletionWaitMs({} as NodeJS.ProcessEnv)).toBe(35_000);
    expect(resolveOkxCompletionWaitMs({ AUDIT_MAX_TOTAL_MS: "15000" } as NodeJS.ProcessEnv)).toBe(
      25_000,
    );
  });

  it("clamps to safe bounds and survives invalid values", () => {
    expect(resolveOkxCompletionWaitMs({ AUDIT_MAX_TOTAL_MS: "-20000" } as NodeJS.ProcessEnv)).toBe(
      OKX_MIN_COMPLETION_WAIT_MS,
    );
    expect(
      resolveOkxCompletionWaitMs({ AUDIT_MAX_TOTAL_MS: "999999999" } as NodeJS.ProcessEnv),
    ).toBe(OKX_MAX_COMPLETION_WAIT_MS);
    expect(resolveOkxCompletionWaitMs({ AUDIT_MAX_TOTAL_MS: "nope" } as NodeJS.ProcessEnv)).toBe(
      35_000,
    );
  });
});

describe("marketplace body schema", () => {
  it("accepts only { targetUrl }", () => {
    expect(okxAuditBodySchema.safeParse({ targetUrl: "https://example.com" }).success).toBe(true);
    expect(
      okxAuditBodySchema.safeParse({ targetUrl: "https://example.com", extra: 1 }).success,
    ).toBe(false);
  });
});

describe("target guard reuse (real engine chain, offline)", () => {
  it("rejects localhost and internal single-label hostnames structurally", () => {
    for (const url of ["https://localhost/", "https://foo.localhost/", "https://intranet/"]) {
      expect(() =>
        validateHostnamePolicy(
          parseTargetUrl(url, { allowedPorts: [80, 443], allowIpLiterals: true }),
        ),
      ).toThrow(/not allowed/i);
    }
  });

  it("rejects private IPv4 and IPv6 literals at parse time", () => {
    for (const url of ["http://127.0.0.1/", "http://10.0.0.1/", "https://[::1]/", "https://[fd00::1]/"]) {
      expect(() =>
        parseTargetUrl(url, { allowedPorts: [80, 443], allowIpLiterals: false }),
      ).toThrow(/IP-literal|not allowed/i);
    }
  });
});
