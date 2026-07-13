import { describe, expect, it } from "vitest";
import { jsonSafeForTransport, stringifyJsonSafe } from "./json-safe.js";
import { decodePaymentSignatureHeader, encodePaymentSignatureHeader } from "./headers.js";
import {
  buildSignTypedDataV4ParamsJson,
  createEip1193BuyerSigner,
  createMockBuyerSigner,
  buildOfficialPaymentAuthorization,
} from "../buyer/build-payment-authorization.js";

describe("json-safe transport (BigInt boundary)", () => {
  it("serializes nested objects containing BigInt", () => {
    const nested = {
      a: 1n,
      b: { c: 2n, d: [3n, "x"] },
      e: "keep",
      f: true,
      g: null,
    };
    const safe = jsonSafeForTransport(nested) as Record<string, unknown>;
    expect(safe.a).toBe("1");
    expect((safe.b as { c: string }).c).toBe("2");
    expect((safe.b as { d: unknown[] }).d[0]).toBe("3");
    expect(JSON.stringify(safe)).toContain('"1"');
  });

  it("preserves BigInt larger than Number.MAX_SAFE_INTEGER exactly", () => {
    const huge = BigInt(Number.MAX_SAFE_INTEGER) + 12345n;
    const s = stringifyJsonSafe({ value: huge });
    expect(s).toContain(huge.toString(10));
    expect(s).not.toContain("e+");
    const parsed = JSON.parse(s) as { value: string };
    expect(parsed.value).toBe(huge.toString(10));
    expect(BigInt(parsed.value)).toBe(huge);
  });

  it("never uses Number() lossy conversion in stringifyJsonSafe", () => {
    const huge = 9007199254740993n; // MAX_SAFE_INTEGER + 2
    const s = stringifyJsonSafe({ n: huge });
    expect(JSON.parse(s).n).toBe("9007199254740993");
    // Number() would become 9007199254740992
    expect(JSON.parse(s).n).not.toBe(String(Number(huge)));
  });

  it("does not patch BigInt.prototype.toJSON", () => {
    expect((BigInt.prototype as { toJSON?: unknown }).toJSON).toBeUndefined();
    stringifyJsonSafe({ x: 1n });
    expect((BigInt.prototype as { toJSON?: unknown }).toJSON).toBeUndefined();
  });

  it("PAYMENT-SIGNATURE encode/decode round-trip preserves exact integer strings", () => {
    const payload = {
      x402Version: 2,
      payload: {
        authorization: {
          value: "10000",
          validAfter: "1",
          validBefore: "9999999999",
          nonce: "0x" + "ab".repeat(32),
        },
        big: 100000000000000000001n,
      },
    };
    const header = encodePaymentSignatureHeader(payload);
    const decoded = decodePaymentSignatureHeader(header) as {
      payload: { authorization: { value: string }; big: string };
    };
    expect(decoded.payload.authorization.value).toBe("10000");
    expect(decoded.payload.big).toBe("100000000000000000001");
  });
});

describe("EIP-1193 typed-data BigInt serialization", () => {
  it("buildSignTypedDataV4ParamsJson accepts BigInt message fields", () => {
    const json = buildSignTypedDataV4ParamsJson({
      domain: {
        name: "USD\u20AE0",
        version: "1",
        chainId: 1952n,
        verifyingContract: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
      },
      types: {
        TransferWithAuthorization: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "value", type: "uint256" },
          { name: "validAfter", type: "uint256" },
          { name: "validBefore", type: "uint256" },
          { name: "nonce", type: "bytes32" },
        ],
      },
      primaryType: "TransferWithAuthorization",
      message: {
        from: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        to: "0x1111111111111111111111111111111111111111",
        value: 10000n,
        validAfter: 1n,
        validBefore: 9999999999n,
        nonce: "0x" + "cd".repeat(32),
      },
    });
    expect(() => JSON.parse(json)).not.toThrow();
    const parsed = JSON.parse(json) as {
      message: { value: string; validAfter: string };
      domain: { chainId: string };
      primaryType: string;
    };
    expect(parsed.primaryType).toBe("TransferWithAuthorization");
    expect(parsed.message.value).toBe("10000");
    expect(parsed.message.validAfter).toBe("1");
    expect(parsed.domain.chainId).toBe("1952");
  });

  it("createEip1193BuyerSigner passes JSON-safe typed data without BigInt error", async () => {
    let captured: string | undefined;
    const provider = {
      request: async (args: { method: string; params?: unknown }) => {
        expect(args.method).toBe("eth_signTypedData_v4");
        const params = args.params as unknown[];
        expect(typeof params[0]).toBe("string");
        expect(typeof params[1]).toBe("string");
        captured = params[1] as string;
        // Must be parseable JSON (this is what failed with bare JSON.stringify + BigInt)
        JSON.parse(captured);
        return "0x" + "ab".repeat(65);
      },
    };
    const signer = createEip1193BuyerSigner(provider, "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    await signer.signTypedData({
      domain: {
        name: "USD\u20AE0",
        version: "1",
        chainId: 1952n,
        verifyingContract: "0x9e29b3aada05bf2d2c827af80bd28dc0b9b4fb0c",
      },
      types: {
        TransferWithAuthorization: [{ name: "value", type: "uint256" }],
      },
      primaryType: "TransferWithAuthorization",
      message: { value: 10000n },
    });
    expect(captured).toBeTruthy();
    expect(captured).toContain('"10000"');
    expect(captured).not.toMatch(/serialize a BigInt/i);
  });

  it("authorization builder encodes PAYMENT-SIGNATURE offline", async () => {
    const { paymentSignatureHeader, payload } = await buildOfficialPaymentAuthorization({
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
          requirementId: "req_bigint_1",
        },
      },
      resource: "/asp/v1/audit",
      signer: createMockBuyerSigner(),
    });
    expect(paymentSignatureHeader.length).toBeGreaterThan(10);
    const decoded = decodePaymentSignatureHeader(paymentSignatureHeader) as {
      payload: { requirementId?: string };
    };
    expect(decoded.payload.requirementId).toBe("req_bigint_1");
    // payload object itself is not stringified into storage
    expect(payload.x402Version).toBe(2);
  });
});
