import { describe, expect, it, vi } from "vitest";
import { createFacilitatorAdapter, FacilitatorAdapter } from "./facilitator-adapter.js";
import { loadX402Config } from "../config/x402-config.js";
import type { OfficialOkxFacilitatorClient } from "./okx-facilitator-client.js";
import type { PaymentPayloadV2, PaymentRequirementAccept } from "../contracts/types.js";

const baseEnv = {
  NODE_ENV: "production",
  X402_ENABLED: "true",
  X402_NETWORK: "eip155:1952",
  X402_CHAIN_ID: "1952",
  X402_PAY_TO: "0x1111111111111111111111111111111111111111",
  X402_PRICE_BASE_UNITS: "10000",
  OKX_API_KEY: "test-api-key-sentinel-AAA",
  OKX_API_SECRET: "test-api-secret-sentinel-BBB",
  OKX_API_PASSPHRASE: "test-passphrase-sentinel-CCC",
} as NodeJS.ProcessEnv;

const payload: PaymentPayloadV2 = {
  x402Version: 2,
  scheme: "exact",
  network: "eip155:1952",
  payload: { authorization: { value: "10000" } },
};

const requirements: PaymentRequirementAccept = {
  scheme: "exact",
  network: "eip155:1952",
  maxAmountRequired: "10000",
  asset: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
  payTo: "0x1111111111111111111111111111111111111111",
  resource: "/asp/v1/audit",
  description: "test",
  mimeType: "application/json",
  maxTimeoutSeconds: 300,
};

function mockOfficialClient(): OfficialOkxFacilitatorClient & {
  calls: { verify: number; settle: number; getSettleStatus: number };
} {
  const calls = { verify: 0, settle: 0, getSettleStatus: 0 };
  return {
    calls,
    async verify() {
      calls.verify += 1;
      return { isValid: true, payer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" };
    },
    async settle() {
      calls.settle += 1;
      return {
        success: true,
        status: "success",
        transaction: `0x${"ab".repeat(32)}`,
        network: "eip155:1952",
      };
    },
    async getSettleStatus(txHash: string) {
      calls.getSettleStatus += 1;
      return { success: true, status: "success", transaction: txHash };
    },
  };
}

describe("production facilitator wiring", () => {
  it("creates official adapter with production + enabled + credentials (no network)", () => {
    const cfg = loadX402Config(baseEnv);
    const client = mockOfficialClient();
    const adapter = createFacilitatorAdapter({
      config: cfg,
      okxClient: client,
      nodeEnv: "production",
    });
    expect(adapter.isOfficialClient()).toBe(true);
    expect(adapter.mode).toBe("official");
  });

  it("verify and settle call official client abstraction", async () => {
    const cfg = loadX402Config(baseEnv);
    const client = mockOfficialClient();
    const adapter = new FacilitatorAdapter({
      config: cfg,
      okxClient: client,
      requireOfficialClient: true,
    });
    await adapter.verify(payload, requirements);
    await adapter.settle(payload, requirements);
    expect(client.calls.verify).toBe(1);
    expect(client.calls.settle).toBe(1);
  });

  it("missing credentials fail closed at config load in production", () => {
    expect(() =>
      loadX402Config({
        ...baseEnv,
        OKX_API_KEY: "",
        OKX_API_SECRET: "",
        OKX_API_PASSPHRASE: "",
      }),
    ).toThrow(/OKX_API_KEY|credentials|passphrase/i);
  });

  it("credentials never appear in adapter error messages", async () => {
    const cfg = loadX402Config(baseEnv);
    const client: OfficialOkxFacilitatorClient = {
      async verify() {
        throw new Error(`leak ${cfg.okxApiKey} ${cfg.okxSecretKey} ${cfg.okxPassphrase}`);
      },
      async settle() {
        throw new Error("unused");
      },
      async getSettleStatus() {
        throw new Error("unused");
      },
    };
    const adapter = new FacilitatorAdapter({ config: cfg, okxClient: client });
    try {
      await adapter.verify(payload, requirements);
      expect.fail("should throw");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      expect(msg).not.toContain("test-api-key-sentinel-AAA");
      expect(msg).not.toContain("test-api-secret-sentinel-BBB");
      expect(msg).not.toContain("test-passphrase-sentinel-CCC");
    }
  });

  it("production does not require injected transport when official client provided", () => {
    const cfg = loadX402Config(baseEnv);
    const adapter = createFacilitatorAdapter({
      config: cfg,
      okxClient: mockOfficialClient(),
      nodeEnv: "production",
    });
    expect(adapter.mode).toBe("official");
  });

  it("test mode still accepts offline transport", async () => {
    const cfg = loadX402Config({ ...baseEnv, NODE_ENV: "test" });
    const verify = vi.fn(async () => ({ isValid: true }));
    const settle = vi.fn(async () => ({ success: true, txHash: "0x1" }));
    const adapter = createFacilitatorAdapter({
      config: cfg,
      transport: { verify, settle },
      nodeEnv: "test",
    });
    expect(adapter.mode).toBe("transport");
    await adapter.verify(payload, requirements);
    expect(verify).toHaveBeenCalledTimes(1);
  });
});
