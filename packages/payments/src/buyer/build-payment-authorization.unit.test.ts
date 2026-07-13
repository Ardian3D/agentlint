import { describe, expect, it } from "vitest";
import {
  buildOfficialPaymentAuthorization,
  createMockBuyerSigner,
} from "./build-payment-authorization.js";
import { decodePaymentSignatureHeader } from "../contracts/headers.js";

describe("official buyer authorization builder", () => {
  it("builds payment payload via ExactEvmScheme with mock signer (offline)", async () => {
    const signer = createMockBuyerSigner();
    const { payload, paymentSignatureHeader } = await buildOfficialPaymentAuthorization({
      accepts: {
        scheme: "exact",
        network: "eip155:1952",
        maxAmountRequired: "10000",
        asset: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
        payTo: "0x1111111111111111111111111111111111111111",
        resource: "/asp/v1/audit",
        description: "test",
        mimeType: "application/json",
        maxTimeoutSeconds: 300,
        extra: {
          name: "USD\u20AE0",
          version: "1",
          assetTransferMethod: "eip3009",
          requirementId: "req_fixture_1",
          testnet: true,
        },
      },
      resource: "/asp/v1/audit",
      signer,
    });

    expect(payload.x402Version).toBe(2);
    expect(payload.network).toBe("eip155:1952");
    expect(payload.payload).toBeTruthy();
    expect(paymentSignatureHeader.length).toBeGreaterThan(10);

    const decoded = decodePaymentSignatureHeader(paymentSignatureHeader) as {
      x402Version: number;
      payload: Record<string, unknown>;
    };
    expect(decoded.x402Version).toBe(2);
    // requirementId injected for server binding
    expect(decoded.payload.requirementId).toBe("req_fixture_1");
  });

  it("user-reject style errors surface from signer", async () => {
    const signer = {
      address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as `0x${string}`,
      async signTypedData() {
        throw new Error("User rejected the request");
      },
    };
    await expect(
      buildOfficialPaymentAuthorization({
        accepts: {
          scheme: "exact",
          network: "eip155:1952",
          maxAmountRequired: "10000",
          asset: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
          payTo: "0x1111111111111111111111111111111111111111",
          resource: "/asp/v1/audit",
          description: "test",
          mimeType: "application/json",
          maxTimeoutSeconds: 300,
          extra: { name: "USD\u20AE0", version: "1", assetTransferMethod: "eip3009" },
        },
        resource: "/asp/v1/audit",
        signer,
      }),
    ).rejects.toThrow(/reject/i);
  });
});
