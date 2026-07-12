import { describe, expect, it, vi } from "vitest";
import { AiErrorCode } from "../contracts/error-codes.js";
import { EnrichmentDeadline, sleepUntil } from "./deadline.js";

describe("EnrichmentDeadline", () => {
  it("caps provider timeout by remaining total budget", () => {
    let t = 1_000;
    const d = new EnrichmentDeadline(500, () => t);
    expect(d.providerTimeoutMs(8_000)).toBe(500);
    t = 1_400;
    expect(d.providerTimeoutMs(8_000)).toBe(100);
    t = 1_600;
    expect(d.providerTimeoutMs(8_000)).toBe(0);
    expect(d.isExpired()).toBe(true);
  });

  it("second attempt does not get a full configured timeout after first burns budget", () => {
    let t = 0;
    const d = new EnrichmentDeadline(200, () => t);
    // first attempt uses almost all
    t = 180;
    const second = d.providerTimeoutMs(5_000);
    expect(second).toBe(20);
    expect(second).toBeLessThan(5_000);
  });
});

describe("sleepUntil", () => {
  it("aborts retry delay when deadline expires", async () => {
    let t = 0;
    const d = new EnrichmentDeadline(50, () => t);
    const sleepImpl = vi.fn(
      (ms: number) =>
        new Promise<void>((resolve) => {
          t += ms; // advance fake clock when sleep is requested
          setTimeout(resolve, 5);
        }),
    );
    // Remaining is 50; request 10_000 delay — must not wait full delay
    t = 40;
    await expect(
      sleepUntil(10_000, {
        deadline: d,
        sleepImpl: sleepImpl as (ms: number, signal?: AbortSignal) => Promise<void>,
      }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_TIMEOUT });
  });

  it("throws immediately when already expired", async () => {
    let t = 100;
    const d = new EnrichmentDeadline(10, () => t);
    t = 200;
    await expect(sleepUntil(100, { deadline: d })).rejects.toMatchObject({
      code: AiErrorCode.AI_TIMEOUT,
    });
  });
});
