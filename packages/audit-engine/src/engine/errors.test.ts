import { describe, expect, it } from "vitest";
import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import { mapTargetSafetyToTerminal } from "./errors.js";

describe("mapTargetSafetyToTerminal", () => {
  it("maps private/blocked targets to rejected", () => {
    const e = new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_RESOLVES_TO_PRIVATE_ADDRESS,
      "private",
    );
    expect(mapTargetSafetyToTerminal(e).status).toBe("rejected");
  });

  it("maps timeouts to timed_out (never coerced to rejected)", () => {
    for (const code of [
      TargetSafetyErrorCode.TARGET_TIMEOUT,
      TargetSafetyErrorCode.TARGET_DNS_TIMEOUT,
    ]) {
      const e = new TargetSafetyError(code, "timeout");
      expect(mapTargetSafetyToTerminal(e).status).toBe("timed_out");
    }
  });

  it("maps TLS and size errors to failed", () => {
    const tls = new TargetSafetyError(TargetSafetyErrorCode.TARGET_TLS_ERROR, "tls");
    expect(mapTargetSafetyToTerminal(tls).status).toBe("failed");
    const big = new TargetSafetyError(TargetSafetyErrorCode.TARGET_RESPONSE_TOO_LARGE, "big");
    expect(mapTargetSafetyToTerminal(big).status).toBe("failed");
  });
});
