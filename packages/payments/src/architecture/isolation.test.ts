import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as publicApi from "../index.js";

const pkgRoot = join(fileURLToPath(new URL("../..", import.meta.url)));
const srcRoot = join(pkgRoot, "src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) {
      if (name === "node_modules" || name === "dist") continue;
      walk(p, out);
    } else if (name.endsWith(".ts") && !name.endsWith(".d.ts")) {
      out.push(p);
    }
  }
  return out;
}

describe("payments package isolation", () => {
  it("exports payment surface without fixture runner at root", () => {
    expect(publicApi).toHaveProperty("PaymentApplicationService");
    expect(publicApi).toHaveProperty("loadX402Config");
    expect(publicApi).not.toHaveProperty("runAllX402Fixtures");
    expect(publicApi).not.toHaveProperty("createMockFacilitatorTransport");
  });

  it("does not import audit-engine or ai-enrichment", () => {
    for (const file of walk(srcRoot)) {
      if (file.endsWith(".test.ts")) continue;
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/@agentlint\/audit-engine/);
      expect(text).not.toMatch(/@agentlint\/ai-enrichment/);
      expect(text).not.toMatch(/scoreAudit/);
    }
  });

  it("only okx-facilitator-client and buyer modules import @okxweb3 at runtime", () => {
    // Runtime import statements only — comments/docs may mention package names.
    const importRe = /(?:from|import)\s+["']@okxweb3\//g;
    for (const file of walk(srcRoot)) {
      if (file.endsWith(".test.ts")) continue;
      const text = readFileSync(file, "utf8");
      if (!importRe.test(text)) continue;
      importRe.lastIndex = 0;
      const base = file.replace(/\\/g, "/").split("/").pop() ?? file;
      // Official facilitator client + ExactEvmScheme buyer only
      expect(
        base === "okx-facilitator-client.ts" || base === "build-payment-authorization.ts",
        `${base} must not import @okxweb3`,
      ).toBe(true);
    }
  });

  it("does not contain custom contract Solidity or deployer scripts", () => {
    for (const file of walk(srcRoot)) {
      if (file.endsWith(".test.ts")) continue;
      const text = readFileSync(file, "utf8");
      // Reject Solidity source / Hardhat deploy tooling — not the word in a regex literal of a test.
      expect(text).not.toMatch(/pragma\s+solidity\s+/);
      expect(text).not.toMatch(/require\(["']hardhat["']\)/);
      expect(text).not.toMatch(/from ["']hardhat["']/);
    }
  });

  it("browser payment header path does not use Node-only base64url Buffer encoding", () => {
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    const headers = stripComments(readFileSync(join(srcRoot, "contracts/headers.ts"), "utf8"));
    const base64url = stripComments(readFileSync(join(srcRoot, "contracts/base64url.ts"), "utf8"));
    expect(headers).not.toMatch(/toString\(\s*["']base64url["']\s*\)/);
    expect(headers).not.toMatch(/from\([^)]+,\s*["']base64url["']\)/);
    expect(base64url).not.toMatch(/toString\(\s*["']base64url["']\s*\)/);
    expect(base64url).not.toMatch(/from\([^)]+,\s*["']base64url["']\)/);
    // Browser barrel re-exports browser-safe encoder
    const browser = readFileSync(join(srcRoot, "browser.ts"), "utf8");
    expect(browser).toMatch(/encodeUtf8ToBase64Url|base64url/);
  });
});
