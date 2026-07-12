import { describe, expect, it } from "vitest";
import { getAuditEngineShellStatus, getAuditEngineStatus } from "./index.js";

describe("audit-engine package status", () => {
  it("reports phase 4 deterministic engine availability", () => {
    const status = getAuditEngineStatus();
    expect(status.packageName).toBe("@agentlint/audit-engine");
    expect(status.phase).toBe(4);
    expect(status.targetSafetyGuard).toBe(true);
    expect(status.deterministicChecks).toBe(true);
    expect(status.scoring).toBe(true);
  });

  it("keeps shell status helper for older callers", () => {
    const shell = getAuditEngineShellStatus();
    expect(shell.packageName).toBe("@agentlint/audit-engine");
    expect(shell.implemented).toBe(true);
  });
});
