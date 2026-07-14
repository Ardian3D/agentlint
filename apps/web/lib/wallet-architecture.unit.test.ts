import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = join(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next" || name === "test-results") continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

function isSelfOrTest(file: string): boolean {
  return (
    file.endsWith(".test.ts") ||
    file.endsWith(".unit.test.ts") ||
    file.endsWith("wallet-architecture.unit.test.ts")
  );
}

describe("web wallet architecture boundaries", () => {
  const files = walk(webRoot).filter((f) => !f.includes(`${join("e2e")}`));
  const prodFiles = files.filter((f) => !isSelfOrTest(f));

  it("does not import database, facilitator, or server payment repos", () => {
    for (const file of prodFiles) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/@agentlint\/database/);
      expect(text, file).not.toMatch(/payment-application-service/);
      expect(text, file).not.toMatch(/okx-facilitator-client/);
      expect(text, file).not.toMatch(/createFacilitatorAdapter/);
      expect(text, file).not.toMatch(/from ["']pg["']/);
    }
  });

  it("does not use Privy or SIWE auth packages", () => {
    for (const file of prodFiles) {
      const text = readFileSync(file, "utf8");
      // Match real package imports only (not the word "privy" in architecture docs/tests).
      expect(text, file).not.toMatch(/from ["']@privy-io/);
      expect(text, file).not.toMatch(/from ["']siwe["']/);
      expect(text, file).not.toMatch(/from ["']@[^"']*siwx/i);
    }
  });

  it("does not call eth_requestAccounts or window.ethereum in production web modules", () => {
    for (const file of prodFiles) {
      const text = stripComments(readFileSync(file, "utf8"));
      expect(text, file).not.toMatch(/eth_requestAccounts/);
      expect(text, file).not.toMatch(/wallet_switchEthereumChain/);
      expect(text, file).not.toMatch(/window\.ethereum/);
    }
  });

  it("uses wagmi/rainbowkit for wallet UI and payments/browser for authorization", () => {
    const paidFlow = readFileSync(join(webRoot, "lib/paid-audit-flow.ts"), "utf8");
    expect(paidFlow).toMatch(/@agentlint\/payments\/browser/);
    expect(paidFlow).toMatch(/buildOfficialPaymentAuthorization/);
    expect(paidFlow).not.toMatch(/window\.ethereum|eth_requestAccounts/);

    const signer = readFileSync(join(webRoot, "lib/wallet-signer.ts"), "utf8");
    expect(signer).toMatch(/createEip1193BuyerSigner|BuyerSigner/);
    expect(signer).not.toMatch(/window\.ethereum/);

    const providers = readFileSync(join(webRoot, "components/web3-providers.tsx"), "utf8");
    expect(providers).toMatch(/WagmiProvider|RainbowKitProvider/);
    expect(providers).toMatch(/@rainbow-me\/rainbowkit/);

    const config = readFileSync(join(webRoot, "lib/wagmi-config.ts"), "utf8");
    expect(config).toMatch(/ssr:\s*true/);
    expect(config).toMatch(/getDefaultConfig|createConfig/);

    const chain = readFileSync(join(webRoot, "lib/xlayer-chain.ts"), "utf8");
    expect(chain).toMatch(/defineChain/);
    expect(chain).toMatch(/1952/);
  });

  it("payment panel does not expose Request paid challenge CTA", () => {
    const panel = readFileSync(join(webRoot, "components/payment-panel.tsx"), "utf8");
    expect(panel).not.toMatch(/Request paid challenge/);
    expect(panel).not.toMatch(/paid-request-challenge/);
  });
});
