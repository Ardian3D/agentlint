import { describe, expect, it } from "vitest";
import { AUDIT_ENGINE_PACKAGE, getAuditEngineShellStatus } from "./index.js";

describe("@agentlint/audit-engine shell", () => {
  it("exports a stable package name", () => {
    expect(AUDIT_ENGINE_PACKAGE).toBe("@agentlint/audit-engine");
  });

  it("reports that the engine is not implemented yet", () => {
    const status = getAuditEngineShellStatus();
    expect(status.implemented).toBe(false);
    expect(status.phase).toBe(1);
    expect(status.message.toLowerCase()).toContain("not implemented");
  });
});
