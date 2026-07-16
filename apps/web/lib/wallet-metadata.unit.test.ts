import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ICON_URL,
  APP_PUBLIC_URL,
  WALLETCONNECT_PLACEHOLDER_PROJECT_ID,
  resolveWalletConnectProjectId,
} from "./wagmi-config";

const webRoot = join(__dirname, "..");

describe("wallet/application metadata", () => {
  it("uses the production origin for wallet app metadata", () => {
    expect(APP_PUBLIC_URL).toBe("https://agentlint.aimlabs.web.id");
    expect(APP_ICON_URL).toBe("https://agentlint.aimlabs.web.id/icon.png");
  });

  it("wagmi config wires production appUrl/appIcon and keeps AgentLint identity", () => {
    const src = readFileSync(join(webRoot, "lib/wagmi-config.ts"), "utf8");
    expect(src).toMatch(/appName:\s*"AgentLint"/);
    expect(src).toMatch(/appUrl:\s*APP_PUBLIC_URL/);
    expect(src).toMatch(/appIcon:\s*APP_ICON_URL/);
    expect(src).not.toMatch(/agentlint\.local/);
    // Project id stays environment-based; no hardcoded real id.
    expect(src).toMatch(/NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID/);
  });

  it("root layout metadata uses the production origin", () => {
    const src = readFileSync(join(webRoot, "app/layout.tsx"), "utf8");
    expect(src).toMatch(/metadataBase:\s*new URL\("https:\/\/agentlint\.aimlabs\.web\.id"\)/);
    expect(src).toMatch(/applicationName:\s*"AgentLint"/);
    expect(src).toMatch(/canonical:\s*"\.\/"/);
  });
});

describe("resolveWalletConnectProjectId", () => {
  it("uses the env value when configured", () => {
    expect(resolveWalletConnectProjectId("abc123projectid")).toEqual({
      projectId: "abc123projectid",
      isConfigured: true,
    });
    expect(resolveWalletConnectProjectId("  padded-id  ").projectId).toBe("padded-id");
  });

  it("falls back to an obvious placeholder when absent (injected wallets unaffected)", () => {
    for (const raw of [undefined, "", "   "]) {
      const resolved = resolveWalletConnectProjectId(raw);
      expect(resolved.isConfigured).toBe(false);
      expect(resolved.projectId).toBe(WALLETCONNECT_PLACEHOLDER_PROJECT_ID);
    }
    // Placeholder must never look like a real WalletConnect Cloud id.
    expect(WALLETCONNECT_PLACEHOLDER_PROJECT_ID).toMatch(/not-configured/);
  });
});
