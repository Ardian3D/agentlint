import { describe, expect, it } from "vitest";
import { resolvePaidPrimaryAction } from "./paid-audit-flow";
import { payButtonLabelFromChallenge, SAFE_PAYMENT_DISPLAY } from "./safe-payment-display";

describe("paid primary CTA state machine", () => {
  const base = {
    formReady: true,
    isConnected: false,
    chainId: undefined as number | undefined,
    busy: false,
    pollActive: false,
    amountLabel: SAFE_PAYMENT_DISPLAY.payButtonLabel,
    flowLocked: false,
  };

  it("disconnected → Connect wallet", () => {
    const a = resolvePaidPrimaryAction(base);
    expect(a.kind).toBe("connect");
    if (a.kind === "connect") expect(a.label).toBe("Connect wallet");
  });

  it("connected wrong chain → Switch to X Layer testnet", () => {
    const a = resolvePaidPrimaryAction({
      ...base,
      isConnected: true,
      chainId: 1,
    });
    expect(a.kind).toBe("switch");
    if (a.kind === "switch") expect(a.label).toMatch(/X Layer/i);
  });

  it("connected correct chain invalid form → disabled Pay", () => {
    const a = resolvePaidPrimaryAction({
      ...base,
      isConnected: true,
      chainId: 1952,
      formReady: false,
    });
    expect(a.kind).toBe("pay");
    if (a.kind === "pay") {
      expect(a.enabled).toBe(false);
      expect(a.label).toMatch(/Pay/i);
    }
  });

  it("connected correct chain form ready → enabled Pay with amount", () => {
    const a = resolvePaidPrimaryAction({
      ...base,
      isConnected: true,
      chainId: 1952,
      formReady: true,
      amountLabel: "Pay 0.01 USD₮0",
    });
    expect(a.kind).toBe("pay");
    if (a.kind === "pay") {
      expect(a.enabled).toBe(true);
      expect(a.label).toBe("Pay 0.01 USD₮0");
    }
  });

  it("busy or poll → busy CTA", () => {
    expect(resolvePaidPrimaryAction({ ...base, busy: true }).kind).toBe("busy");
    expect(
      resolvePaidPrimaryAction({ ...base, isConnected: true, chainId: 1952, pollActive: true })
        .kind,
    ).toBe("busy");
  });

  it("hidePaymentCta after settle → no Pay button", () => {
    const a = resolvePaidPrimaryAction({
      ...base,
      isConnected: true,
      chainId: 1952,
      hidePaymentCta: true,
    });
    expect(a.kind).toBe("hidden");
  });

  it("pay button label uses challenge amount when present", () => {
    expect(payButtonLabelFromChallenge("0.01 USDT0")).toBe("Pay 0.01 USDT0");
    expect(payButtonLabelFromChallenge(null)).toBe(SAFE_PAYMENT_DISPLAY.payButtonLabel);
  });

  it("never exposes Request paid challenge as primary label", () => {
    const states = [
      resolvePaidPrimaryAction(base),
      resolvePaidPrimaryAction({ ...base, isConnected: true, chainId: 1 }),
      resolvePaidPrimaryAction({ ...base, isConnected: true, chainId: 1952 }),
    ];
    for (const s of states) {
      if (s.kind === "hidden" || s.kind === "busy") continue;
      expect(s.label.toLowerCase()).not.toMatch(/request paid challenge|request challenge/);
    }
  });
});
