import { describe, expect, it } from "vitest";
import {
  loadX402Config,
  XLAYER_MAINNET_CAIP2,
  XLAYER_TESTNET_CAIP2,
  formatAmountForDisplay,
} from "./x402-config.js";

const base = {
  NODE_ENV: "development",
  X402_ENABLED: "false",
} as NodeJS.ProcessEnv;

describe("loadX402Config", () => {
  it("defaults to disabled without requiring payTo", () => {
    const cfg = loadX402Config({ ...base });
    expect(cfg.enabled).toBe(false);
    expect(cfg.version).toBe(2);
    expect(cfg.network).toBe(XLAYER_TESTNET_CAIP2);
  });

  it("refuses mainnet when enabled", () => {
    expect(() =>
      loadX402Config({
        ...base,
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_MAINNET_CAIP2,
        X402_CHAIN_ID: "196",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
      }),
    ).toThrow(/mainnet/i);
  });

  it("requires payTo when enabled", () => {
    expect(() =>
      loadX402Config({
        ...base,
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_TESTNET_CAIP2,
        X402_CHAIN_ID: "1952",
        X402_PRICE_BASE_UNITS: "10000",
      }),
    ).toThrow(/PAY_TO/);
  });

  it("rejects zero address recipient", () => {
    expect(() =>
      loadX402Config({
        ...base,
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_TESTNET_CAIP2,
        X402_CHAIN_ID: "1952",
        X402_PAY_TO: "0x0000000000000000000000000000000000000000",
        X402_PRICE_BASE_UNITS: "10000",
      }),
    ).toThrow(/zero address/i);
  });

  it("rejects credentialed facilitator URL", () => {
    expect(() =>
      loadX402Config({
        ...base,
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_TESTNET_CAIP2,
        X402_CHAIN_ID: "1952",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
        X402_FACILITATOR_URL: "https://user:pass@web3.okx.com",
      }),
    ).toThrow(/credentials/i);
  });

  it("accepts valid testnet enabled config", () => {
    const cfg = loadX402Config({
      ...base,
      X402_ENABLED: "true",
      X402_NETWORK: XLAYER_TESTNET_CAIP2,
      X402_CHAIN_ID: "1952",
      X402_PAY_TO: "0xAbCdEf0123456789AbCdEf0123456789AbCdEf01",
      X402_PRICE_BASE_UNITS: "10000",
    });
    expect(cfg.enabled).toBe(true);
    expect(cfg.payTo).toBe("0xabcdef0123456789abcdef0123456789abcdef01");
    expect(cfg.priceBaseUnits).toBe("10000");
    expect(cfg.testnet).toBe(true);
    expect(cfg.explorerTxBaseUrl).toBe("https://www.oklink.com/x-layer-testnet/tx");
  });

  it("rejects mainnet explorer TX base URL", () => {
    expect(() =>
      loadX402Config({
        ...base,
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_TESTNET_CAIP2,
        X402_CHAIN_ID: "1952",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
        X402_EXPLORER_TX_BASE_URL: "https://www.oklink.com/x-layer-mainnet/tx",
      }),
    ).toThrow(/mainnet|testnet/i);
  });

  it("converts ASP_PRICE_USD to base units when base units unset", () => {
    const cfg = loadX402Config({
      ...base,
      X402_ENABLED: "true",
      X402_NETWORK: XLAYER_TESTNET_CAIP2,
      X402_CHAIN_ID: "1952",
      X402_PAY_TO: "0x1111111111111111111111111111111111111111",
      ASP_PRICE_USD: "0.01",
      X402_ASSET_DECIMALS: "6",
    });
    expect(cfg.priceBaseUnits).toBe("10000");
  });

  it("formats display amount without floating point authority", () => {
    expect(formatAmountForDisplay("10000", 6, "USDT0")).toContain("0.01");
  });

  it("production enabled requires OKX credentials", () => {
    expect(() =>
      loadX402Config({
        NODE_ENV: "production",
        X402_ENABLED: "true",
        X402_NETWORK: XLAYER_TESTNET_CAIP2,
        X402_CHAIN_ID: "1952",
        X402_PAY_TO: "0x1111111111111111111111111111111111111111",
        X402_PRICE_BASE_UNITS: "10000",
      }),
    ).toThrow(/OKX_API/);
  });

  it("production enabled accepts complete credentials", () => {
    const cfg = loadX402Config({
      NODE_ENV: "production",
      X402_ENABLED: "true",
      X402_NETWORK: XLAYER_TESTNET_CAIP2,
      X402_CHAIN_ID: "1952",
      X402_PAY_TO: "0x1111111111111111111111111111111111111111",
      X402_PRICE_BASE_UNITS: "10000",
      OKX_API_KEY: "k",
      OKX_API_SECRET: "s",
      OKX_API_PASSPHRASE: "p",
    });
    expect(cfg.enabled).toBe(true);
    expect(cfg.okxApiKey).toBe("k");
  });
});
