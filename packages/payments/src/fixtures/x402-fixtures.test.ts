import { describe, expect, it } from "vitest";
import { runAllX402Fixtures } from "./run-x402-fixtures.js";

describe("x402 offline fixtures", () => {
  it("passes all deterministic fixture cases without network", async () => {
    const { failed, results } = await runAllX402Fixtures();
    const fails = results.filter((r) => !r.ok);
    expect(fails, JSON.stringify(fails, null, 2)).toEqual([]);
    expect(failed).toBe(0);
  });
});
