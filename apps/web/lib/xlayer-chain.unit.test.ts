import { describe, expect, it } from "vitest";
import {
  XLAYER_TESTNET_CAIP2,
  XLAYER_TESTNET_CHAIN_ID,
  XLAYER_TESTNET_CHAIN_ID_HEX,
  isXLayerTestnet,
  shortenAddress,
  xLayerTestnet,
} from "./xlayer-chain";

describe("xLayer testnet chain", () => {
  it("uses chain id 1952 / 0x7a0 / eip155:1952", () => {
    expect(XLAYER_TESTNET_CHAIN_ID).toBe(1952);
    expect(XLAYER_TESTNET_CHAIN_ID_HEX).toBe("0x7a0");
    expect(XLAYER_TESTNET_CAIP2).toBe("eip155:1952");
    expect(xLayerTestnet.id).toBe(1952);
    expect(xLayerTestnet.testnet).toBe(true);
    expect(xLayerTestnet.nativeCurrency.symbol).toBe("OKB");
  });

  it("isXLayerTestnet only accepts 1952", () => {
    expect(isXLayerTestnet(1952)).toBe(true);
    expect(isXLayerTestnet(196)).toBe(false);
    expect(isXLayerTestnet(1)).toBe(false);
    expect(isXLayerTestnet(undefined)).toBe(false);
  });

  it("shortens addresses safely", () => {
    expect(shortenAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234…5678");
  });
});
