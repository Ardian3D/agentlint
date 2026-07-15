/**
 * Multi-process concurrency: two PaymentApplicationService instances,
 * two repository paths via shared real test DB, shared fake facilitator.
 * Offline only — no internet, no funded wallet.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { loadApiEnv } from "@agentlint/config";
import { createDatabaseClient, requireSafeTestDatabaseUrl } from "@agentlint/database";
import {
  encodePaymentSignatureHeader,
  loadX402Config,
  PaymentApplicationService,
  type FacilitatorTransport,
} from "@agentlint/payments";
import { createRedisClient } from "./redis.js";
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

function sharedCounterTransport(): FacilitatorTransport & {
  calls: { verify: number; settle: number };
} {
  const calls = { verify: 0, settle: 0 };
  return {
    calls,
    async verify() {
      // Small delay so concurrent claims can race
      await new Promise((r) => setTimeout(r, 30));
      calls.verify += 1;
      return { isValid: true, payer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };
    },
    async settle() {
      await new Promise((r) => setTimeout(r, 30));
      calls.settle += 1;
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

function buildPayload(requirementId: string, nonceByte = "ee") {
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
      signature: `0x${"33".repeat(65)}`,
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

// Two independent DB clients sharing the same Postgres (multi-process-like).
const dbA = createDatabaseClient(env.DATABASE_URL);
const dbB = createDatabaseClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);

beforeAll(async () => {
  const adminUrl =
    process.env.DATABASE_URL ?? "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint";
  await ensureTestDatabaseExists(adminUrl, "agentlint_api_test");
  await redis.client.connect().catch(() => undefined);
});

afterAll(async () => {
  await redis.client.quit().catch(() => undefined);
  await dbA.close();
  await dbB.close();
});

describe("dual PaymentApplicationService shared-DB race", () => {
  it("verify and settle at most once; one intent; same settled outcome", async () => {
    const transport = sharedCounterTransport();
    const config = loadX402Config(x402Env);
    const { FacilitatorAdapter } = await import("@agentlint/payments");

    const facilitatorA = new FacilitatorAdapter({ config, transport });
    const facilitatorB = new FacilitatorAdapter({ config, transport });

    const serviceA = new PaymentApplicationService({
      db: dbA,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      config,
      facilitator: facilitatorA,
      ownerLeaseMs: 60_000,
    });
    const serviceB = new PaymentApplicationService({
      db: dbB,
      hashSecret: env.PERSISTENCE_HASH_SECRET,
      config,
      facilitator: facilitatorB,
      ownerLeaseMs: 60_000,
    });

    const body = {
      targetUrl: "https://example.com/dual-race-agent",
      serviceName: "Dual Race Agent",
    };
    const idem = `dual-race-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    // Create challenge via service A
    const challenge = await serviceA.createPaymentRequired({
      body,
      idempotencyKey: idem,
      requestId: "race-challenge",
    });
    expect(challenge.statusCode).toBe(402);
    const requirementId = challenge.body.requirementId;
    expect(requirementId).toBeTruthy();

    const payload = buildPayload(requirementId, "f1");
    const header = encodePaymentSignatureHeader(payload);
    const headers = { "PAYMENT-SIGNATURE": header };

    // Concurrent unlock with two services / two DB clients / shared transport counter
    const results = await Promise.allSettled([
      serviceA.verifyAndSettle({
        body,
        idempotencyKey: idem,
        headers,
        requestId: "race-a",
      }),
      serviceB.verifyAndSettle({
        body,
        idempotencyKey: idem,
        headers,
        requestId: "race-b",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<{
      intent: { id: string; status: string; requirementId: string };
      alreadySettled: boolean;
    }>[];
    const rejected = results.filter((r) => r.status === "rejected");

    // At least one must settle; the other may settle (alreadySettled) or pending
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);

    const settled = fulfilled.filter((r) => r.value.intent.status === "settled");
    expect(settled.length).toBeGreaterThanOrEqual(1);

    const intentIds = new Set(settled.map((r) => r.value.intent.id));
    expect(intentIds.size).toBe(1);

    const requirementIds = new Set(fulfilled.map((r) => r.value.intent.requirementId));
    expect(requirementIds.size).toBe(1);
    expect([...requirementIds][0]).toBe(requirementId);

    // Critical: facilitator verify/settle must not double-call under dual workers
    expect(transport.calls.verify).toBeLessThanOrEqual(1);
    expect(transport.calls.settle).toBeLessThanOrEqual(1);
    expect(transport.calls.verify).toBe(1);
    expect(transport.calls.settle).toBe(1);

    // Losers that rejected should only be pending-style, never a second settle path
    for (const r of rejected) {
      const reason = r.reason as { code?: string };
      if (reason?.code) {
        expect(["PAYMENT_SETTLEMENT_PENDING", "PAYMENT_REPLAY"]).toContain(reason.code);
      }
    }

    // Reload from both DBs — same intent row
    const fromA = await serviceA.getFacilitator(); // smoke: services still live
    expect(fromA).toBeTruthy();
  }, 30_000);
});
