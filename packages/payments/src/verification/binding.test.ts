import { describe, expect, it } from "vitest";
import { assertPaymentBindings } from "./binding.js";
import type { X402RuntimeConfig } from "../config/x402-config.js";
import { PaymentError } from "../contracts/errors.js";

const config: X402RuntimeConfig = {
  enabled: true,
  version: 2,
  network: "eip155:1952",
  chainId: 1952,
  rpcUrl: "https://testrpc.xlayer.tech/terigon",
  explorerUrl: "https://www.okx.com/web3/explorer/xlayer-test",
  assetAddress: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
  assetSymbol: "USDT0",
  assetDecimals: 6,
  payTo: "0x1111111111111111111111111111111111111111",
  priceBaseUnits: "10000",
  priceVersion: "v1",
  facilitatorUrl: "https://web3.okx.com",
  verifyTimeoutMs: 15_000,
  settleTimeoutMs: 60_000,
  confirmationPolicy: "sync",
  paymentTtlSeconds: 300,
  okxApiKey: "",
  okxSecretKey: "",
  okxPassphrase: "",
  scheme: "exact",
  testnet: true,
};

describe("assertPaymentBindings", () => {
  const expiresAt = new Date(Date.now() + 60_000);

  it("accepts matching payload", () => {
    expect(() =>
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: "eip155:1952",
          payload: {
            authorization: {
              to: "0x1111111111111111111111111111111111111111",
              value: "10000",
            },
          },
          accepted: {
            scheme: "exact",
            network: "eip155:1952",
            maxAmountRequired: "10000",
            asset: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
            payTo: "0x1111111111111111111111111111111111111111",
            resource: "/asp/v1/audit",
          },
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: "10000",
        expiresAt,
      }),
    ).not.toThrow();
  });

  it("rejects wrong network", () => {
    expect(() =>
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: "eip155:196",
          payload: {},
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: "10000",
        expiresAt,
      }),
    ).toThrow(PaymentError);
  });

  it("rejects expired requirement", () => {
    expect(() =>
      assertPaymentBindings({
        payload: { x402Version: 2, scheme: "exact", network: "eip155:1952", payload: {} },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: "10000",
        expiresAt: new Date(Date.now() - 1000),
      }),
    ).toThrow(/expired/i);
  });

  it("rejects numeric amount", () => {
    expect(() =>
      assertPaymentBindings({
        payload: {
          x402Version: 2,
          scheme: "exact",
          network: "eip155:1952",
          payload: { authorization: { value: 10000 as unknown as string } },
        },
        config,
        resource: "/asp/v1/audit",
        amountBaseUnits: "10000",
        expiresAt,
      }),
    ).toThrow(/floating/i);
  });
});
