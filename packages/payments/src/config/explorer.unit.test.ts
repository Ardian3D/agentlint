import { describe, expect, it } from "vitest";
import {
  DEFAULT_X402_EXPLORER_TX_BASE_URL,
  buildExplorerTxUrl,
  isValidSettlementTxHash,
  parseExplorerTxBaseUrl,
  shortenTxHash,
} from "./explorer.js";

const VALID_TX = "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";

describe("explorer TX base + URL builder", () => {
  it("defaults to OKLink X Layer testnet path", () => {
    expect(parseExplorerTxBaseUrl(undefined)).toBe(DEFAULT_X402_EXPLORER_TX_BASE_URL);
    expect(DEFAULT_X402_EXPLORER_TX_BASE_URL).toBe("https://www.oklink.com/x-layer-testnet/tx");
  });

  it("accepts verified testnet explorer base", () => {
    const base = parseExplorerTxBaseUrl("https://www.oklink.com/x-layer-testnet/tx/");
    expect(base).toBe("https://www.oklink.com/x-layer-testnet/tx");
  });

  it("rejects mainnet explorer path", () => {
    expect(() => parseExplorerTxBaseUrl("https://www.oklink.com/x-layer-mainnet/tx")).toThrow(
      /mainnet|testnet/i,
    );
    expect(() => parseExplorerTxBaseUrl("https://www.oklink.com/x-layer/tx")).toThrow(
      /mainnet|testnet/i,
    );
  });

  it("rejects non-HTTPS, credentials, query, fragment, unknown host", () => {
    expect(() => parseExplorerTxBaseUrl("http://www.oklink.com/x-layer-testnet/tx")).toThrow(
      /HTTPS/i,
    );
    expect(() =>
      parseExplorerTxBaseUrl("https://user:pass@www.oklink.com/x-layer-testnet/tx"),
    ).toThrow(/credentials/i);
    expect(() => parseExplorerTxBaseUrl("https://www.oklink.com/x-layer-testnet/tx?x=1")).toThrow(
      /query|fragment/i,
    );
    expect(() => parseExplorerTxBaseUrl("https://www.oklink.com/x-layer-testnet/tx#frag")).toThrow(
      /query|fragment/i,
    );
    expect(() => parseExplorerTxBaseUrl("https://evil.example/x-layer-testnet/tx")).toThrow(
      /allowlisted/i,
    );
  });

  it("builds explorer URL only for valid settlement tx hash", () => {
    const base = DEFAULT_X402_EXPLORER_TX_BASE_URL;
    expect(buildExplorerTxUrl(base, VALID_TX)).toBe(`${base}/${VALID_TX}`);
    expect(buildExplorerTxUrl(base, "0xshort")).toBeNull();
    expect(buildExplorerTxUrl(base, null)).toBeNull();
    expect(buildExplorerTxUrl(base, "not-a-hash")).toBeNull();
  });

  it("validates settlement tx hash shape", () => {
    expect(isValidSettlementTxHash(VALID_TX)).toBe(true);
    expect(isValidSettlementTxHash("0x" + "a".repeat(63))).toBe(false);
    expect(
      isValidSettlementTxHash("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"),
    ).toBe(false);
  });

  it("shortens valid hashes only", () => {
    expect(shortenTxHash(VALID_TX)).toMatch(/^0xabcd…6789$/);
    expect(shortenTxHash("bad")).toBe("");
  });
});
