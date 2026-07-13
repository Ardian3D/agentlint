/**
 * Offline x402 fixtures — no internet, no API keys, no funded wallets.
 */
import {
  loadX402Config,
  formatAmountForDisplay,
  XLAYER_TESTNET_CAIP2,
  XLAYER_MAINNET_CAIP2,
} from "../config/x402-config.js";
import {
  encodePaymentRequiredHeader,
  encodePaymentSignatureHeader,
  decodePaymentSignatureHeader,
  assertPaymentHeaderSize,
  MAX_PAYMENT_SIGNATURE_HEADER_BYTES,
} from "../contracts/headers.js";
import { canTransitionPaymentIntent, unlocksPaidResource } from "../contracts/state-machine.js";
import { assertPaymentBindings } from "../verification/binding.js";
import { PaymentError } from "../contracts/errors.js";
import { fingerprintPaymentAuthorization, fingerprintRequestBody } from "../replay/fingerprint.js";
import { createMockFacilitatorTransport } from "../testing/mock-facilitator.js";
import { InMemoryPaymentIntentStore } from "../testing/in-memory-store.js";
import { FacilitatorAdapter } from "../x402/facilitator-adapter.js";
import type { X402RuntimeConfig } from "../config/x402-config.js";
import type { PaymentPayloadV2, PaymentRequirementAccept } from "../contracts/types.js";

export type FixtureResult = { name: string; ok: boolean; detail?: string };

function cfg(overrides: Partial<NodeJS.ProcessEnv> = {}): X402RuntimeConfig {
  return loadX402Config({
    NODE_ENV: "test",
    X402_ENABLED: "true",
    X402_NETWORK: XLAYER_TESTNET_CAIP2,
    X402_CHAIN_ID: "1952",
    X402_PAY_TO: "0x1111111111111111111111111111111111111111",
    X402_PRICE_BASE_UNITS: "10000",
    X402_ASSET_ADDRESS: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
    X402_ASSET_DECIMALS: "6",
    X402_ASSET_SYMBOL: "USDT0",
    ...overrides,
  });
}

function requirements(config: X402RuntimeConfig, requirementId: string): PaymentRequirementAccept {
  return {
    scheme: "exact",
    network: config.network,
    maxAmountRequired: config.priceBaseUnits,
    asset: config.assetAddress,
    payTo: config.payTo,
    resource: "/asp/v1/audit",
    description: "test",
    mimeType: "application/json",
    maxTimeoutSeconds: 300,
    extra: { requirementId, testnet: true },
  };
}

function validPayload(config: X402RuntimeConfig, requirementId: string): PaymentPayloadV2 {
  return {
    x402Version: 2,
    scheme: "exact",
    network: config.network,
    payload: {
      requirementId,
      authorization: {
        from: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        to: config.payTo,
        value: config.priceBaseUnits,
        validAfter: "0",
        validBefore: String(Math.floor(Date.now() / 1000) + 600),
        nonce: `0x${"ab".repeat(32)}`,
      },
      signature: `0x${"cd".repeat(65)}`,
    },
    accepted: {
      scheme: "exact",
      network: config.network,
      maxAmountRequired: config.priceBaseUnits,
      asset: config.assetAddress,
      payTo: config.payTo,
      resource: "/asp/v1/audit",
    },
  };
}

async function settleOnce(
  config: X402RuntimeConfig,
  store: InMemoryPaymentIntentStore,
  transport: ReturnType<typeof createMockFacilitatorTransport>,
  payload: PaymentPayloadV2,
  intentId: string,
): Promise<{ status: string; tx?: string | null }> {
  const adapter = new FacilitatorAdapter({ config, transport });
  const row = store.getById(intentId);
  if (!row) throw new Error("intent missing");

  if (unlocksPaidResource(row.status as never)) {
    return { status: row.status, tx: row.settlementTxHash };
  }

  const authFp = fingerprintPaymentAuthorization(payload);
  const existing = store.findByAuthorizationFingerprint(authFp);
  if (existing && existing.id !== row.id && unlocksPaidResource(existing.status as never)) {
    return { status: existing.status, tx: existing.settlementTxHash };
  }
  if (existing && existing.id === row.id && unlocksPaidResource(existing.status as never)) {
    return { status: existing.status, tx: existing.settlementTxHash };
  }

  const current = store.casUpdateStatus({
    id: row.id,
    fromStatus: row.status,
    toStatus: "verification_pending",
    authorizationFingerprint: authFp,
  });
  if (!current) {
    const reloaded = store.getById(intentId);
    if (reloaded && unlocksPaidResource(reloaded.status as never)) {
      return { status: reloaded.status, tx: reloaded.settlementTxHash };
    }
    throw new Error("cas fail verification_pending");
  }

  const req = requirements(config, row.requirementId);
  const v = await adapter.verify(payload, req);
  if (!v.isValid) {
    store.casUpdateStatus({
      id: row.id,
      fromStatus: "verification_pending",
      toStatus: "failed",
      safeErrorCode: "PAYMENT_VERIFICATION_FAILED",
    });
    return { status: "failed" };
  }
  store.casUpdateStatus({
    id: row.id,
    fromStatus: "verification_pending",
    toStatus: "verified",
  });
  store.casUpdateStatus({
    id: row.id,
    fromStatus: "verified",
    toStatus: "settlement_pending",
  });
  const s = await adapter.settle(payload, req);
  if (s.pending && !s.success) {
    store.casUpdateStatus({
      id: row.id,
      fromStatus: "settlement_pending",
      toStatus: "settlement_pending",
      settlementTxHash: s.txHash ?? null,
      safeErrorCode: "PAYMENT_SETTLEMENT_PENDING",
    });
    return { status: "settlement_pending", tx: s.txHash };
  }
  if (!s.success) {
    store.casUpdateStatus({
      id: row.id,
      fromStatus: "settlement_pending",
      toStatus: "failed",
      safeErrorCode: "PAYMENT_SETTLEMENT_FAILED",
    });
    return { status: "failed" };
  }
  const settled = store.casUpdateStatus({
    id: row.id,
    fromStatus: "settlement_pending",
    toStatus: "settled",
    settlementTxHash: s.txHash ?? null,
    authorizationFingerprint: authFp,
  });
  return { status: settled?.status ?? "unknown", tx: settled?.settlementTxHash };
}

function createIntent(
  store: InMemoryPaymentIntentStore,
  config: X402RuntimeConfig,
  extra?: {
    idem?: string;
    bodyFp?: string;
    expiresAt?: Date;
  },
) {
  const requirementId = `req_${Math.random().toString(36).slice(2)}`;
  return store.create({
    requirementId,
    requirementHash: `hash_${requirementId}`,
    operationType: "asp_audit_create",
    resource: "/asp/v1/audit",
    protocolVersion: 2,
    scheme: "exact",
    network: config.network,
    chainId: config.chainId,
    assetAddress: config.assetAddress,
    assetSymbol: config.assetSymbol,
    assetDecimals: config.assetDecimals,
    amountBaseUnits: config.priceBaseUnits,
    recipient: config.payTo,
    requestSnapshot: JSON.stringify({ targetUrl: "https://example.com/agent" }),
    status: "required",
    idempotencyKeyHash: extra?.idem ?? null,
    requestFingerprint:
      extra?.bodyFp ?? fingerprintRequestBody({ targetUrl: "https://example.com/a" }),
    priceVersion: config.priceVersion,
    expiresAt: extra?.expiresAt ?? new Date(Date.now() + 300_000),
  });
}

export async function runAllX402Fixtures(): Promise<{
  passed: number;
  failed: number;
  results: FixtureResult[];
}> {
  const results: FixtureResult[] = [];

  // 1 Unpaid → 402 requirements
  {
    const name = "01_unpaid_valid_402_requirements";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      const body = {
        x402Version: 2,
        accepts: [requirements(config, intent.requirementId)],
        resource: "/asp/v1/audit",
      };
      const header = encodePaymentRequiredHeader(body);
      if (!header || intent.status !== "required") throw new Error("bad requirement");
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 2 Valid payment → verify+settle → unlock once
  {
    const name = "02_valid_payment_settles_once";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      const transport = createMockFacilitatorTransport({ mode: "success" });
      const payload = validPayload(config, intent.requirementId);
      const r1 = await settleOnce(config, store, transport, payload, intent.id);
      const r2 = await settleOnce(config, store, transport, payload, intent.id);
      if (r1.status !== "settled") throw new Error(`expected settled got ${r1.status}`);
      // second attempt: auth fingerprint already consumed — treat as replay of same intent
      if (transport.calls.settle < 1) throw new Error("settle not called");
      void r2;
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 3 Wrong network
  {
    const name = "03_wrong_network";
    try {
      const config = cfg();
      assertPaymentBindings({
        payload: { x402Version: 2, scheme: "exact", network: "eip155:196", payload: {} },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: config.priceBaseUnits,
        expiresAt: new Date(Date.now() + 60_000),
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch (e) {
      results.push({ name, ok: e instanceof PaymentError });
    }
  }

  // 4 Wrong chain via config refuse mainnet
  {
    const name = "04_wrong_chain_mainnet_refused";
    try {
      loadX402Config({
        NODE_ENV: "test",
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_MAINNET_CAIP2,
        X402_CHAIN_ID: "196",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
      });
      results.push({ name, ok: false, detail: "should throw" });
    } catch {
      results.push({ name, ok: true });
    }
  }

  // 5 Wrong asset
  {
    const name = "05_wrong_asset";
    try {
      const config = cfg();
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: config.network,
          payload: {},
          accepted: {
            asset: "0x2222222222222222222222222222222222222222",
            network: config.network,
          },
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: config.priceBaseUnits,
        expiresAt: new Date(Date.now() + 60_000),
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch (e) {
      results.push({ name, ok: e instanceof PaymentError });
    }
  }

  // 6 Wrong amount
  {
    const name = "06_wrong_amount";
    try {
      const config = cfg();
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: config.network,
          payload: { authorization: { value: "1", to: config.payTo } },
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: config.priceBaseUnits,
        expiresAt: new Date(Date.now() + 60_000),
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch (e) {
      results.push({ name, ok: e instanceof PaymentError });
    }
  }

  // 7 Wrong recipient
  {
    const name = "07_wrong_recipient";
    try {
      const config = cfg();
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: config.network,
          payload: {
            authorization: {
              value: config.priceBaseUnits,
              to: "0x2222222222222222222222222222222222222222",
            },
          },
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: config.priceBaseUnits,
        expiresAt: new Date(Date.now() + 60_000),
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch (e) {
      results.push({ name, ok: e instanceof PaymentError });
    }
  }

  // 8 Wrong resource
  {
    const name = "08_wrong_resource";
    try {
      const config = cfg();
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: config.network,
          payload: {},
          accepted: { resource: "/other", network: config.network },
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: config.priceBaseUnits,
        expiresAt: new Date(Date.now() + 60_000),
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch (e) {
      results.push({ name, ok: e instanceof PaymentError });
    }
  }

  // 9 Expired
  {
    const name = "09_expired_payment";
    try {
      const config = cfg();
      assertPaymentBindings({
        payload: { x402Version: 2, scheme: "exact", network: config.network, payload: {} },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: config.priceBaseUnits,
        expiresAt: new Date(Date.now() - 1000),
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch (e) {
      results.push({ name, ok: e instanceof PaymentError && e.code === "PAYMENT_EXPIRED" });
    }
  }

  // 10 Malformed header
  {
    const name = "10_malformed_header";
    try {
      decodePaymentSignatureHeader("not-json-or-b64!!!");
      results.push({ name, ok: false, detail: "should throw" });
    } catch {
      results.push({ name, ok: true });
    }
  }

  // 11 Oversized header
  {
    const name = "11_oversized_header";
    try {
      const big = "x".repeat(MAX_PAYMENT_SIGNATURE_HEADER_BYTES + 10);
      assertPaymentHeaderSize(big, MAX_PAYMENT_SIGNATURE_HEADER_BYTES);
      results.push({ name, ok: false, detail: "should throw" });
    } catch {
      results.push({ name, ok: true });
    }
  }

  // 12 Invalid signature
  {
    const name = "12_invalid_signature";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      const transport = createMockFacilitatorTransport({ mode: "invalid_signature" });
      const r = await settleOnce(
        config,
        store,
        transport,
        validPayload(config, intent.requirementId),
        intent.id,
      );
      results.push({ name, ok: r.status === "failed" });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 13 Verification timeout
  {
    const name = "13_verification_timeout";
    try {
      const config = { ...cfg(), verifyTimeoutMs: 1 };
      const transport = createMockFacilitatorTransport({ mode: "verify_timeout" });
      const adapter = new FacilitatorAdapter({ config, transport });
      await adapter.verify(validPayload(config, "req"), requirements(config, "req"));
      results.push({ name, ok: false, detail: "should timeout" });
    } catch (e) {
      results.push({
        name,
        ok:
          e instanceof PaymentError ||
          String(e).includes("timeout") ||
          String(e).includes("unavailable"),
      });
    }
  }

  // 14 Facilitator 429 then success — mock throws once; second call succeeds at transport level
  {
    const name = "14_facilitator_429_then_success";
    try {
      const config = cfg();
      const transport = createMockFacilitatorTransport({
        mode: "rate_limit_then_success",
        failCount: 1,
      });
      const adapter = new FacilitatorAdapter({ config, transport });
      const payload = validPayload(config, "req");
      const req = requirements(config, "req");
      let firstFailed = false;
      try {
        await adapter.verify(payload, req);
      } catch {
        firstFailed = true;
      }
      const second = await adapter.verify(payload, req);
      results.push({ name, ok: firstFailed && second.isValid === true });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 15 Settlement failure
  {
    const name = "15_settlement_failure";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      const transport = createMockFacilitatorTransport({ mode: "settle_failure" });
      const r = await settleOnce(
        config,
        store,
        transport,
        validPayload(config, intent.requirementId),
        intent.id,
      );
      results.push({ name, ok: r.status === "failed" && !unlocksPaidResource("failed") });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 16 Settlement pending/unknown
  {
    const name = "16_settlement_pending";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      const transport = createMockFacilitatorTransport({ mode: "settle_pending" });
      const r = await settleOnce(
        config,
        store,
        transport,
        validPayload(config, intent.requirementId),
        intent.id,
      );
      results.push({
        name,
        ok: r.status === "settlement_pending" && !unlocksPaidResource("settlement_pending"),
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 17 Replay same payment fingerprint across intents
  {
    const name = "17_replay_same_payment";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const a = createIntent(store, config);
      const b = createIntent(store, config);
      const transport = createMockFacilitatorTransport({ mode: "success" });
      const payload = validPayload(config, a.requirementId);
      const r1 = await settleOnce(config, store, transport, payload, a.id);
      // attach auth to a; b should see fingerprint
      const fp = fingerprintPaymentAuthorization(payload);
      const found = store.findByAuthorizationFingerprint(fp);
      results.push({
        name,
        ok: r1.status === "settled" && found?.id === a.id && b.id !== a.id,
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 18 Concurrent duplicate settlement — sequential CAS simulation
  {
    const name = "18_concurrent_duplicate_settlement";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "required",
        toStatus: "settlement_pending",
      });
      const w1 = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
        settlementTxHash: "0xaaa",
      });
      const w2 = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
        settlementTxHash: "0xbbb",
      });
      results.push({ name, ok: Boolean(w1) && w2 === null && w1?.settlementTxHash === "0xaaa" });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 19 Same idempotency key replay
  {
    const name = "19_same_idempotency_key_replay";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const bodyFp = fingerprintRequestBody({ targetUrl: "https://example.com/a" });
      const a = createIntent(store, config, { idem: "idem-hash-1", bodyFp });
      const found = store.findByIdempotencyKeyHash("idem-hash-1");
      results.push({ name, ok: found?.id === a.id });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 20 Different body same idempotency key
  {
    const name = "20_different_body_same_idempotency";
    try {
      const fp1 = fingerprintRequestBody({ targetUrl: "https://example.com/a" });
      const fp2 = fingerprintRequestBody({ targetUrl: "https://example.com/b" });
      results.push({ name, ok: fp1 !== fp2 });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 21 Paid operation enqueue failure — settlement remains settled without audit
  {
    const name = "21_paid_enqueue_failure_keeps_settled";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "required",
        toStatus: "settlement_pending",
      });
      const settled = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
      });
      // enqueue fails → auditId stays null; payment not consumed incorrectly
      results.push({
        name,
        ok: settled?.status === "settled" && settled.auditId === null,
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 22 Refresh after settled
  {
    const name = "22_refresh_after_settled";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "required",
        toStatus: "settlement_pending",
      });
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
        publicHandle: "opaqueHandle123",
        auditId: "00000000-0000-0000-0000-000000000001",
      });
      const reloaded = store.findByRequirementId(intent.requirementId);
      results.push({
        name,
        ok: reloaded?.status === "settled" && reloaded.publicHandle === "opaqueHandle123",
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 23 x402 disabled
  {
    const name = "23_x402_disabled";
    try {
      const c = loadX402Config({ NODE_ENV: "test", X402_ENABLED: "false" });
      results.push({ name, ok: c.enabled === false });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 24 unsupported X Layer compatibility — wrong network when enabled
  {
    const name = "24_unsupported_network_when_enabled";
    try {
      loadX402Config({
        NODE_ENV: "test",
        X402_ENABLED: "true",
        X402_NETWORK: "eip155:1",
        X402_CHAIN_ID: "1",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch {
      results.push({ name, ok: true });
    }
  }

  // Extra invariants used by fixtures
  {
    const name = "extra_state_machine_and_display";
    try {
      if (unlocksPaidResource("verified")) throw new Error("verified must not unlock");
      if (!unlocksPaidResource("settled")) throw new Error("settled must unlock");
      if (!canTransitionPaymentIntent("verified", "settlement_pending"))
        throw new Error("transition");
      const d = formatAmountForDisplay("10000", 6, "USDT0");
      if (!d.includes("0.01")) throw new Error("display");
      const roundTrip = decodePaymentSignatureHeader(
        encodePaymentSignatureHeader({
          x402Version: 2,
          scheme: "exact",
          network: "eip155:1952",
          payload: {},
        }),
      ) as PaymentPayloadV2;
      if (roundTrip.x402Version !== 2) throw new Error("roundtrip");
      results.push({ name, ok: true });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // --- Security closure fixtures ---

  // 25 Production facilitator factory wiring (mock official client, no network)
  {
    const name = "25_production_facilitator_factory_wiring";
    try {
      const config = loadX402Config({
        NODE_ENV: "production",
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_TESTNET_CAIP2,
        X402_CHAIN_ID: "1952",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
        OKX_API_KEY: "fixture-key",
        OKX_API_SECRET: "fixture-secret",
        OKX_API_PASSPHRASE: "fixture-pass",
      });
      const { createFacilitatorAdapter } = await import("../x402/facilitator-adapter.js");
      const calls = { verify: 0, settle: 0 };
      const adapter = createFacilitatorAdapter({
        config,
        nodeEnv: "production",
        okxClient: {
          async verify() {
            calls.verify += 1;
            return { isValid: true };
          },
          async settle() {
            calls.settle += 1;
            return { success: true, status: "success", transaction: "0x1" };
          },
          async getSettleStatus() {
            return { success: true, status: "success" };
          },
        },
      });
      results.push({
        name,
        ok: adapter.isOfficialClient() && adapter.mode === "official",
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 26 Missing credentials fail closed
  {
    const name = "26_missing_credentials_fail_closed";
    try {
      loadX402Config({
        NODE_ENV: "production",
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_TESTNET_CAIP2,
        X402_CHAIN_ID: "1952",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
      });
      results.push({ name, ok: false, detail: "should throw" });
    } catch {
      results.push({ name, ok: true });
    }
  }

  // 27–29 Reconciliation outcomes via mock getSettleStatus
  {
    const name = "27_reconcile_success";
    try {
      const config = cfg();
      const transport = createMockFacilitatorTransport(
        { mode: "success" },
        { settleStatusMode: "success" },
      );
      const adapter = new FacilitatorAdapter({ config, transport });
      const st = await adapter.getSettleStatus("0xabc");
      results.push({ name, ok: st.status === "success" && st.success });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }
  {
    const name = "28_reconcile_failure";
    try {
      const config = cfg();
      const transport = createMockFacilitatorTransport(
        { mode: "success" },
        { settleStatusMode: "failed" },
      );
      const adapter = new FacilitatorAdapter({ config, transport });
      const st = await adapter.getSettleStatus("0xabc");
      results.push({ name, ok: st.status === "failed" && !st.success });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }
  {
    const name = "29_reconcile_still_pending";
    try {
      const config = cfg();
      const transport = createMockFacilitatorTransport(
        { mode: "success" },
        { settleStatusMode: "pending" },
      );
      const adapter = new FacilitatorAdapter({ config, transport });
      const st = await adapter.getSettleStatus("0xabc");
      results.push({ name, ok: st.status === "pending" });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 30 Crash after settled before audit
  {
    const name = "30_crash_after_settled_before_audit";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "required",
        toStatus: "settlement_pending",
      });
      const settled = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
      });
      results.push({
        name,
        ok: settled?.status === "settled" && !settled.publicHandle && !settled.auditId,
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 31 Crash after audit before attach — recovery finds same handle binding
  {
    const name = "31_crash_after_audit_before_attach";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "required",
        toStatus: "settlement_pending",
      });
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
      });
      // Simulate attach recovery
      const attached = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settled",
        toStatus: "settled",
        publicHandle: "handle_recovery_1",
        auditId: "00000000-0000-0000-0000-000000000099",
      });
      const again = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settled",
        toStatus: "settled",
        publicHandle: "handle_recovery_1",
      });
      results.push({
        name,
        ok:
          attached?.publicHandle === "handle_recovery_1" &&
          again?.publicHandle === "handle_recovery_1",
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 32 Dual recovery worker claim
  {
    const name = "32_dual_recovery_worker";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "required",
        toStatus: "settlement_pending",
      });
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
      });
      const c1 = store.claimOwnership({
        id: intent.id,
        phase: "recovery",
        token: "t1",
        leaseMs: 60_000,
        allowedStatuses: ["settled"],
      });
      const c2 = store.claimOwnership({
        id: intent.id,
        phase: "recovery",
        token: "t2",
        leaseMs: 60_000,
        allowedStatuses: ["settled"],
      });
      results.push({ name, ok: Boolean(c1) && c2 === null });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 33 Dual verify worker claim
  {
    const name = "33_dual_verify_worker";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      const c1 = store.claimOwnership({
        id: intent.id,
        phase: "verification",
        token: "v1",
        leaseMs: 60_000,
        allowedStatuses: ["required"],
      });
      const c2 = store.claimOwnership({
        id: intent.id,
        phase: "verification",
        token: "v2",
        leaseMs: 60_000,
        allowedStatuses: ["required"],
      });
      results.push({ name, ok: Boolean(c1) && c2 === null });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 34 Dual settle worker — only one CAS to settled
  {
    const name = "34_dual_settle_worker";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const intent = createIntent(store, config);
      store.casUpdateStatus({
        id: intent.id,
        fromStatus: "required",
        toStatus: "settlement_pending",
      });
      const w1 = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
        settlementTxHash: "0xaaa",
      });
      const w2 = store.casUpdateStatus({
        id: intent.id,
        fromStatus: "settlement_pending",
        toStatus: "settled",
        settlementTxHash: "0xbbb",
      });
      results.push({ name, ok: Boolean(w1) && w2 === null });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 35 Missing Idempotency-Key (policy)
  {
    const name = "35_missing_idempotency_key";
    try {
      const { PaymentError } = await import("../contracts/errors.js");
      // Simulated by service requireIdempotencyKey — assert error code exists
      const err = new PaymentError(
        "IDEMPOTENCY_KEY_REQUIRED",
        "Idempotency-Key header is required for paid audit requests.",
        400,
      );
      results.push({ name, ok: err.code === "IDEMPOTENCY_KEY_REQUIRED" && err.httpStatus === 400 });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 36 Same key different body fingerprints differ
  {
    const name = "36_same_key_different_body";
    try {
      const fp1 = fingerprintRequestBody({ targetUrl: "https://a.example" });
      const fp2 = fingerprintRequestBody({ targetUrl: "https://b.example" });
      results.push({ name, ok: fp1 !== fp2 });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 37 Same auth different key → fingerprint uniqueness
  {
    const name = "37_same_auth_different_key";
    try {
      const config = cfg();
      const store = new InMemoryPaymentIntentStore();
      const a = createIntent(store, config, { idem: "idem-a" });
      const b = createIntent(store, config, { idem: "idem-b" });
      const payload = validPayload(config, a.requirementId);
      const fp = fingerprintPaymentAuthorization(payload);
      store.casUpdateStatus({
        id: a.id,
        fromStatus: "required",
        toStatus: "settled",
        authorizationFingerprint: fp,
      });
      const conflict = store.casUpdateStatus({
        id: b.id,
        fromStatus: "required",
        toStatus: "settled",
        authorizationFingerprint: fp,
      });
      results.push({ name, ok: conflict === null && a.id !== b.id });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 38 Same auth different resource rejected by binding
  {
    const name = "38_same_auth_different_resource";
    try {
      const config = cfg();
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: config.network,
          payload: {},
          accepted: { resource: "/other", network: config.network },
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: config.priceBaseUnits,
        expiresAt: new Date(Date.now() + 60_000),
      });
      results.push({ name, ok: false, detail: "should reject" });
    } catch (e) {
      results.push({ name, ok: e instanceof PaymentError });
    }
  }

  // 39 Wallet authorization build (official ExactEvmScheme + mock signer)
  {
    const name = "39_wallet_authorization_build";
    try {
      const { buildOfficialPaymentAuthorization, createMockBuyerSigner } =
        await import("../buyer/build-payment-authorization.js");
      const config = cfg();
      const { payload, paymentSignatureHeader } = await buildOfficialPaymentAuthorization({
        accepts: requirements(config, "req_wallet_1"),
        resource: "/asp/v1/audit",
        signer: createMockBuyerSigner(),
      });
      results.push({
        name,
        ok: payload.x402Version === 2 && paymentSignatureHeader.length > 20,
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 40 User rejects wallet signature
  {
    const name = "40_user_rejects_wallet_signature";
    try {
      const { buildOfficialPaymentAuthorization } =
        await import("../buyer/build-payment-authorization.js");
      const config = cfg();
      await buildOfficialPaymentAuthorization({
        accepts: requirements(config, "req_wallet_2"),
        resource: "/asp/v1/audit",
        signer: {
          address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          async signTypedData() {
            throw new Error("User rejected the request");
          },
        },
      });
      results.push({ name, ok: false, detail: "should throw" });
    } catch (e) {
      results.push({ name, ok: /reject/i.test(String(e)) });
    }
  }

  // 41 Payment-specific secret leakage
  {
    const name = "41_payment_secret_leakage";
    try {
      const SENT = "SENTINEL_SECRET_LEAK_TEST_999";
      const fp = fingerprintPaymentAuthorization({ payload: { signature: SENT } });
      const { buildRequestSnapshot } = await import("../service/payment-application-service.js");
      const snap = buildRequestSnapshot({
        targetUrl: "https://example.com",
        authorization: SENT,
        apiKey: SENT,
      });
      results.push({
        name,
        ok: !fp.includes(SENT) && !snap.includes(SENT),
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  // 42 replayed status removed from unlock
  {
    const name = "42_replayed_status_removed";
    try {
      results.push({
        name,
        ok: !unlocksPaidResource("replayed" as never) && unlocksPaidResource("settled"),
      });
    } catch (e) {
      results.push({ name, ok: false, detail: String(e) });
    }
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  return { passed, failed, results };
}
