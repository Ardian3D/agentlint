import { describe, expect, it } from "vitest";
import { auditModeQuery, parseAuditModeParam } from "./audit-mode";

describe("audit mode URL source of truth", () => {
  it("defaults invalid/absent to free", () => {
    expect(parseAuditModeParam(undefined)).toBe("free");
    expect(parseAuditModeParam(null)).toBe("free");
    expect(parseAuditModeParam("")).toBe("free");
    expect(parseAuditModeParam("PAID")).toBe("free");
    expect(parseAuditModeParam("unknown")).toBe("free");
  });

  it("accepts paid only as exact lowercase", () => {
    expect(parseAuditModeParam("paid")).toBe("paid");
    expect(parseAuditModeParam("free")).toBe("free");
  });

  it("handles array search params", () => {
    expect(parseAuditModeParam(["paid", "free"])).toBe("paid");
    expect(parseAuditModeParam(["nope"])).toBe("free");
  });

  it("builds mode query strings", () => {
    expect(auditModeQuery("paid")).toBe("mode=paid");
    expect(auditModeQuery("free")).toBe("mode=free");
  });
});
