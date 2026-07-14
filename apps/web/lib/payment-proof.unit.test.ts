import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("payment proof UI safety", () => {
  it("explorer link uses noopener noreferrer and accessible label", () => {
    const src = readFileSync(join(__dirname, "../components/payment-proof.tsx"), "utf8");
    expect(src).toMatch(/rel="noopener noreferrer"/);
    expect(src).toMatch(/referrerPolicy="no-referrer"/);
    expect(src).toMatch(/target="_blank"/);
    expect(src).toMatch(/View payment transaction on X Layer Testnet Explorer/);
    expect(src).toMatch(/data-testid="payment-explorer-link"/);
    expect(src).toMatch(/TESTNET/);
  });

  it("does not POST payment while opening explorer (anchor only)", () => {
    const src = readFileSync(join(__dirname, "../components/payment-proof.tsx"), "utf8");
    // Ignore comments — only enforce no live payment calls in executable source.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    expect(code).not.toMatch(/createPaidAudit|fetch\(|eth_send|wallet\.request/);
    expect(code).toMatch(/<a[\s\S]*href=\{proof\.explorerUrl\}/);
  });

  it("report view only renders proof when present (free omits section)", () => {
    const report = readFileSync(join(__dirname, "../components/report-view.tsx"), "utf8");
    expect(report).toMatch(/report\.paymentProof/);
    expect(report).toMatch(/PaymentProof/);
  });
});
