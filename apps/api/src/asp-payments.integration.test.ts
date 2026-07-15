/**
 * Phase 7 ASP payment gate — offline mocks only (no internet, no funded wallet).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pg from "pg";
import { loadApiEnv } from "@agentlint/config";
import { createDatabaseClient, requireSafeTestDatabaseUrl } from "@agentlint/database";
import { encodePaymentSignatureHeader, type FacilitatorTransport } from "@agentlint/payments";
import { createApp } from "./app.js";
import { createLogger } from "./logger.js";
import { createRedisClient } from "./redis.js";
import type { AuditJobQueue } from "./services/audit-job-queue.js";
import { testRedisUrl } from "./test-redis-url.js";

const API_TEST_DB_URL =
  process.env.API_TEST_DATABASE_URL ??
  "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_api_test";

async function ensureTestDatabaseExists(adminUrl: string, testDbName: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: adminUrl, max: 1 });
  try {
    const exists = await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [testDbName]);
    if (exists.rowCount === 0) {
      await pool.query(`CREATE DATABASE ${testDbName}`);
    }
  } finally {
    await pool.end();
  }
}

const testUrl = requireSafeTestDatabaseUrl(API_TEST_DB_URL);

const env = loadApiEnv({
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: testUrl,
  REDIS_URL: testRedisUrl(),
  PERSISTENCE_HASH_SECRET:
    process.env.PERSISTENCE_HASH_SECRET ?? "test-persistence-hash-secret-value",
  PORT: "4000",
  LOG_LEVEL: "silent",
  WEB_BASE_URL: "http://localhost:3000",
  CORS_ORIGINS: "http://localhost:3000",
});

const logger = createLogger("silent");
const db = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);

const stubQueue: AuditJobQueue = {
  enqueue: async () => ({ enqueued: true }),
  start: () => undefined,
  stop: async () => undefined,
} as unknown as AuditJobQueue;

const testRateLimits = {
  auditCreatePerIp: {
    namespace: `rl:test:asp:create:ip:${process.pid}`,
    limit: 10_000,
    windowSeconds: 3600,
  },
  auditCreatePerTarget: {
    namespace: `rl:test:asp:create:target:${process.pid}`,
    limit: 10_000,
    windowSeconds: 3600,
  },
  reportRead: {
    namespace: `rl:test:asp:report:${process.pid}`,
    limit: 10_000,
    windowSeconds: 60,
  },
  statusPoll: {
    namespace: `rl:test:asp:status:${process.pid}`,
    limit: 10_000,
    windowSeconds: 60,
  },
} as const;

const x402Env = {
  NODE_ENV: "test",
  X402_ENABLED: "true",
  X402_VERSION: "2",
  X402_NETWORK: "eip155:1952",
  X402_CHAIN_ID: "1952",
  X402_PAY_TO: "0x1111111111111111111111111111111111111111",
  X402_PRICE_BASE_UNITS: "10000",
  X402_ASSET_ADDRESS: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
  X402_ASSET_SYMBOL: "USDT0",
  X402_ASSET_DECIMALS: "6",
  X402_RPC_URL: "https://testrpc.xlayer.tech/terigon",
  X402_FACILITATOR_URL: "https://web3.okx.com",
  X402_PAYMENT_TTL_SECONDS: "300",
} as NodeJS.ProcessEnv;

function mockSuccessTransport(): FacilitatorTransport & {
  calls: { verify: number; settle: number };
} {
  const calls = { verify: 0, settle: 0 };
  return {
    calls,
    async verify() {
      calls.verify += 1;
      return { isValid: true, payer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };
    },
    async settle() {
      calls.settle += 1;
      // Unique tx hash per settle to avoid unique index collisions across tests.
      const rand = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`
        .padEnd(64, "0")
        .slice(0, 64);
      return {
        success: true,
        txHash: `0x${rand}`,
        networkId: "eip155:1952",
      };
    },
  };
}

function mockPendingSettleTransport(): FacilitatorTransport {
  return {
    async verify() {
      return { isValid: true, payer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };
    },
    async settle() {
      const rand = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`
        .padEnd(64, "0")
        .slice(0, 64);
      return { success: false, pending: true, txHash: `0x${rand}` };
    },
  };
}

function buildPayload(requirementId: string, nonceByte = "11") {
  return {
    x402Version: 2,
    scheme: "exact",
    network: "eip155:1952",
    payload: {
      requirementId,
      authorization: {
        from: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        to: "0x1111111111111111111111111111111111111111",
        value: "10000",
        validAfter: "0",
        validBefore: String(Math.floor(Date.now() / 1000) + 600),
        nonce: `0x${nonceByte.repeat(32)}`,
      },
      signature: `0x${"22".repeat(65)}`,
    },
    accepted: {
      scheme: "exact",
      network: "eip155:1952",
      maxAmountRequired: "10000",
      asset: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
      payTo: "0x1111111111111111111111111111111111111111",
      resource: "/asp/v1/audit",
      extra: { requirementId, testnet: true },
    },
  };
}

const body = {
  targetUrl: "https://example.com/agent",
  serviceName: "ASP Test Agent",
};

function createPaidApp(transport: FacilitatorTransport) {
  return createApp({
    env,
    logger,
    db,
    redis,
    version: "0.1.0",
    jobQueue: stubQueue,
    startWorker: false,
    trustProxy: false,
    aiEnabled: false,
    rateLimits: testRateLimits,
    facilitatorTransport: transport,
    x402Env,
  });
}

function createDisabledApp() {
  return createApp({
    env,
    logger,
    db,
    redis,
    version: "0.1.0",
    jobQueue: stubQueue,
    startWorker: false,
    rateLimits: testRateLimits,
    x402Env: { NODE_ENV: "test", X402_ENABLED: "false" },
  });
}

beforeAll(async () => {
  const adminUrl =
    process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint";
  await ensureTestDatabaseExists(adminUrl, "agentlint_api_test");
  await redis.client.connect().catch(() => undefined);
  // Ensure payment_intents exists on API test DB (same migration set as main).
  const pool = new pg.Pool({ connectionString: testUrl, max: 1 });
  try {
    await pool.query(`SELECT 1 FROM payment_intents LIMIT 1`);
  } catch {
    console.warn(
      "payment_intents missing on API test DB — run: DATABASE_URL=...agentlint_api_test pnpm db:migrate",
    );
  } finally {
    await pool.end();
  }
});

afterAll(async () => {
  await redis.client.quit().catch(() => undefined);
  await db.close();
});

describe("POST /asp/v1/audit payment gate", () => {
  it("returns 503 when x402 is disabled", async () => {
    const app = createDisabledApp();
    const res = await request(app).post("/asp/v1/audit").send(body);
    expect(res.status).toBe(503);
    expect(res.body.error?.code).toBe("PAYMENT_DISABLED");
  });

  it("returns 402 with payment requirements when unpaid", async () => {
    const app = createPaidApp(mockSuccessTransport());
    const res = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", `asp-unpaid-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .send(body);

    expect(res.status).toBe(402);
    const pr = res.headers["payment-required"] ?? res.headers["PAYMENT-REQUIRED"];
    expect(pr).toBeTruthy();
    expect(res.body.error?.code).toBe("PAYMENT_REQUIRED");
    expect(res.body.error?.details?.testnet).toBe(true);
    expect(res.body.error?.details?.resource).toBe("/asp/v1/audit");
    expect(res.body.error?.details?.accepts?.[0]?.network).toBe("eip155:1952");
    expect(res.body.error?.details?.accepts?.[0]?.maxAmountRequired).toBe("10000");
    expect(res.body.meta?.paymentStatus).toBe("required");
    // Challenge must not leak internal payment intent / audit UUID in details
    expect(res.body.error?.details).not.toHaveProperty("intentId");
    expect(res.body.error?.details).not.toHaveProperty("auditId");
    expect(res.body.error?.details).not.toHaveProperty("id");
  });

  it("rejects missing Idempotency-Key", async () => {
    const app = createPaidApp(mockSuccessTransport());
    const res = await request(app).post("/asp/v1/audit").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
  });

  it("rejects client price/asset overrides", async () => {
    const app = createPaidApp(mockSuccessTransport());
    const res = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", `asp-override-${Date.now()}`)
      .send({ ...body, price: "0.01", asset: "0xabc" });
    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe("INVALID_REQUEST");
  });

  it("unlocks audit after valid settle", async () => {
    const transport = mockSuccessTransport();
    const app = createPaidApp(transport);
    const idem = `asp-settle-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    expect(challenge.status).toBe(402);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    expect(requirementId).toBeTruthy();

    const payload = buildPayload(requirementId, "a1");
    const paid = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);

    // Durable enqueue accepts with 202 (Phase 6 contract)
    expect(
      { status: paid.status, body: paid.body, settleCalls: transport.calls.settle },
      "paid ASP response",
    ).toMatchObject({ status: 202 });
    expect(paid.body.data?.publicHandle).toBeTruthy();
    expect(paid.body.meta?.paymentStatus).toBe("settled");
    expect(paid.body.meta?.testnet).toBe(true);
    expect(transport.calls.settle).toBeGreaterThanOrEqual(1);
    expect(paid.body.data).not.toHaveProperty("id");
    expect(paid.body.data).not.toHaveProperty("auditId");
  });

  it("does not unlock when settlement is only pending", async () => {
    const app = createPaidApp(mockPendingSettleTransport());
    const idem = `asp-pending-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    const payload = buildPayload(requirementId, "b2");

    const res = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);

    expect(res.status).toBe(202);
    expect(res.body.data?.publicHandle).toBeUndefined();
    expect(res.body.meta?.paymentStatus).toBe("settlement_pending");
    expect(res.body.error?.details?.requirementId).toBe(requirementId);
  });

  it("GET payment status returns safe DTO after settle and attaches audit_id", async () => {
    const transport = mockSuccessTransport();
    const app = createPaidApp(transport);
    const idem = `asp-status-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    const payload = buildPayload(requirementId, "e5");

    const paid = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);
    expect(paid.status).toBe(202);
    const publicHandle = paid.body.data?.publicHandle as string;
    expect(publicHandle).toBeTruthy();

    const statusRes = await request(app).get(`/asp/v1/payments/${requirementId}/status`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.headers["cache-control"]).toMatch(/no-store/i);
    expect(statusRes.headers["x-robots-tag"]).toMatch(/noindex/i);
    expect(statusRes.body.data?.schemaVersion).toBe("payment-status-v1");
    expect(statusRes.body.data?.paymentStatus).toBe("settled");
    expect(statusRes.body.data?.settlementPending).toBe(false);
    expect(statusRes.body.data?.auditReady).toBe(true);
    expect(statusRes.body.data?.publicHandle).toBe(publicHandle);
    expect(statusRes.body.data?.statusUrl).toBe(`/audits/${publicHandle}`);
    // reportUrl only when reportReady; pending/enqueued audits may omit it.
    if (statusRes.body.data?.reportUrl) {
      expect(statusRes.body.data.reportUrl).toBe(`/reports/${publicHandle}`);
    }
    expect(statusRes.body.data?.testnet).toBe(true);
    // statusUrl must be relative product path (not absolute facilitator redirect)
    expect(statusRes.body.data?.statusUrl).toMatch(/^\/audits\//);
    expect(String(statusRes.body.data?.statusUrl)).not.toMatch(/^https?:\/\//);
    // Settled proof with server-built explorer URL (when mock provides valid tx hash)
    const proof = statusRes.body.data?.paymentProof;
    expect(proof).toBeTruthy();
    expect(proof?.schemaVersion).toBe("payment-proof-v1");
    expect(proof?.status).toBe("settled");
    expect(proof?.testnet).toBe(true);
    if (proof?.explorerUrl) {
      expect(proof.explorerUrl).toMatch(
        /^https:\/\/www\.oklink\.com\/x-layer-testnet\/tx\/0x[0-9a-fA-F]{64}$/,
      );
      expect(proof.explorerUrl).not.toMatch(/mainnet/i);
    }
    // No internal IDs or raw payment field names
    const blob = JSON.stringify(statusRes.body);
    expect(blob).not.toMatch(/PAYMENT-SIGNATURE|authorizationFingerprint/i);
    expect(blob).not.toMatch(/"settlementTxHash"/);
    expect(statusRes.body.data).not.toHaveProperty("intentId");
    expect(statusRes.body.data).not.toHaveProperty("auditId");
    expect(statusRes.body.data).not.toHaveProperty("id");
    expect(statusRes.body.data).not.toHaveProperty("settlementTxHash");

    // DB: audit_id + public_handle both set; safe_error_code cleared
    const pool = new pg.Pool({ connectionString: testUrl, max: 1 });
    try {
      const row = await pool.query(
        `SELECT audit_id, public_handle, safe_error_code, status
         FROM payment_intents WHERE requirement_id = $1`,
        [requirementId],
      );
      expect(row.rows[0]?.status).toBe("settled");
      expect(row.rows[0]?.public_handle).toBe(publicHandle);
      expect(row.rows[0]?.audit_id).toBeTruthy();
      expect(row.rows[0]?.safe_error_code).toBeNull();
    } finally {
      await pool.end();
    }
  });

  it("GET payment status returns safe 404 for unknown requirement", async () => {
    const app = createPaidApp(mockSuccessTransport());
    const res = await request(app).get("/asp/v1/payments/req_doesnotexist999999/status");
    expect(res.status).toBe(404);
    expect(res.body.error?.code).toBe("NOT_FOUND");
    expect(res.body).not.toHaveProperty("data");
  });

  it("GET payment status rejects malformed requirement id with safe 404", async () => {
    const app = createPaidApp(mockSuccessTransport());
    const res = await request(app).get("/asp/v1/payments/not-valid/status");
    expect(res.status).toBe(404);
  });

  it("repairs settled row with public_handle and null audit_id (single attach)", async () => {
    const transport = mockSuccessTransport();
    const app = createPaidApp(transport);
    const idem = `asp-repair-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    const payload = buildPayload(requirementId, "f6");
    const paid = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);
    const publicHandle = paid.body.data?.publicHandle as string;

    const pool = new pg.Pool({ connectionString: testUrl, max: 1 });
    try {
      // Simulate historical partial attach: clear audit_id, set stale pending error
      await pool.query(
        `UPDATE payment_intents
         SET audit_id = NULL, safe_error_code = 'PAYMENT_SETTLEMENT_PENDING'
         WHERE requirement_id = $1`,
        [requirementId],
      );

      const paymentService = app.locals.paymentService!;
      const intent = await pool.query(`SELECT id FROM payment_intents WHERE requirement_id = $1`, [
        requirementId,
      ]);
      const intentId = intent.rows[0]?.id as string;

      // Resolve audit by handle (same as recovery path)
      const audit = await pool.query(`SELECT id FROM audits WHERE public_handle = $1`, [
        publicHandle,
      ]);
      const auditId = audit.rows[0]?.id as string;
      expect(auditId).toBeTruthy();

      // Two concurrent repair attaches must not conflict or create a second audit
      const [a, b] = await Promise.all([
        paymentService.attachAudit({ intentId, publicHandle, auditId }),
        paymentService.attachAudit({ intentId, publicHandle, auditId }),
      ]);
      expect(a?.auditId ?? b?.auditId).toBe(auditId);
      expect(a?.publicHandle ?? b?.publicHandle).toBe(publicHandle);

      const after = await pool.query(
        `SELECT audit_id, public_handle, safe_error_code FROM payment_intents WHERE requirement_id = $1`,
        [requirementId],
      );
      expect(after.rows[0]?.audit_id).toBe(auditId);
      expect(after.rows[0]?.public_handle).toBe(publicHandle);
      expect(after.rows[0]?.safe_error_code).toBeNull();

      const auditCount = await pool.query(
        `SELECT count(*)::int AS c FROM audits WHERE public_handle = $1`,
        [publicHandle],
      );
      expect(auditCount.rows[0]?.c).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it("rejects wrong amount binding", async () => {
    const app = createPaidApp(mockSuccessTransport());
    const idem = `asp-amt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    const payload = buildPayload(requirementId, "c3");
    (payload.payload as { authorization: { value: string } }).authorization.value = "1";

    const res = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.data?.publicHandle).toBeUndefined();
  });

  it("settled without attached audit keeps auditReady false and omits statusUrl", async () => {
    const transport = mockSuccessTransport();
    const app = createPaidApp(transport);
    const idem = `asp-noattach-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    const payload = buildPayload(requirementId, "g7");
    const paid = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);
    expect(paid.status).toBe(202);
    const publicHandle = paid.body.data?.publicHandle as string;
    expect(publicHandle).toBeTruthy();

    const pool = new pg.Pool({ connectionString: testUrl, max: 1 });
    try {
      // Detach handle to simulate settled-before-attach window.
      await pool.query(
        `UPDATE payment_intents
         SET public_handle = NULL, audit_id = NULL
         WHERE requirement_id = $1 AND status = 'settled'`,
        [requirementId],
      );

      const statusRes = await request(app).get(`/asp/v1/payments/${requirementId}/status`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data?.paymentStatus).toBe("settled");
      expect(statusRes.body.data?.auditReady).toBe(false);
      expect(statusRes.body.data?.publicHandle).toBeNull();
      expect(statusRes.body.data?.statusUrl).toBeNull();
      expect(statusRes.body.data?.reportUrl).toBeNull();
    } finally {
      // Re-attach so DB cleanup stays consistent for other tests.
      await pool
        .query(
          `UPDATE payment_intents SET public_handle = $2
           WHERE requirement_id = $1`,
          [requirementId, publicHandle],
        )
        .catch(() => undefined);
      await pool.end();
    }
  });

  it("payment status statusUrl resolves to GET audit API 200 for same handle", async () => {
    const transport = mockSuccessTransport();
    const app = createPaidApp(transport);
    const idem = `asp-handoff-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    const payload = buildPayload(requirementId, "h8");
    const paid = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);
    expect(paid.status).toBe(202);
    const publicHandle = paid.body.data?.publicHandle as string;

    const statusRes = await request(app).get(`/asp/v1/payments/${requirementId}/status`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data?.auditReady).toBe(true);
    expect(statusRes.body.data?.publicHandle).toBe(publicHandle);
    expect(statusRes.body.data?.statusUrl).toBe(`/audits/${publicHandle}`);

    const auditRes = await request(app).get(`/api/v1/audits/${publicHandle}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data?.publicHandle).toBe(publicHandle);

    const pool = new pg.Pool({ connectionString: testUrl, max: 1 });
    try {
      const row = await pool.query(
        `SELECT pi.public_handle AS pi_handle, a.public_handle AS a_handle, a.status
         FROM payment_intents pi
         LEFT JOIN audits a ON a.id = pi.audit_id
         WHERE pi.requirement_id = $1`,
        [requirementId],
      );
      expect(row.rows[0]?.pi_handle).toBe(publicHandle);
      expect(row.rows[0]?.a_handle).toBe(publicHandle);
      // Exactly one audit for this handle
      const count = await pool.query(
        `SELECT count(*)::int AS c FROM audits WHERE public_handle = $1`,
        [publicHandle],
      );
      expect(count.rows[0]?.c).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it("idempotent retry after settle returns same handle", async () => {
    const transport = mockSuccessTransport();
    const app = createPaidApp(transport);
    const idem = `asp-idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const challenge = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .send(body);
    const requirementId = challenge.body.error?.details?.requirementId as string;
    const payload = buildPayload(requirementId, "d4");

    const first = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);
    expect(first.status).toBe(202);
    const handle = first.body.data.publicHandle as string;

    const second = await request(app)
      .post("/asp/v1/audit")
      .set("Idempotency-Key", idem)
      .set("PAYMENT-SIGNATURE", encodePaymentSignatureHeader(payload))
      .send(body);
    expect([200, 202]).toContain(second.status);
    expect(second.body.data.publicHandle).toBe(handle);
    // Replay of settled payment + same idempotency returns existing audit
    expect(
      second.body.data.created === false || second.body.meta?.paymentStatus === "settled",
    ).toBe(true);
  });

  it("free preview path remains available", async () => {
    const app = createPaidApp(mockSuccessTransport());
    const res = await request(app)
      .post("/api/v1/audits")
      .set("Idempotency-Key", `free-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .send(body);
    expect([200, 202]).toContain(res.status);
    expect(res.body.data?.publicHandle).toBeTruthy();
  });
});
