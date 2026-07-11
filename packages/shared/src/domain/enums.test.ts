import { describe, expect, it } from "vitest";
import {
  auditModeSchema,
  auditSourceSchema,
  auditStatusSchema,
  gradeSchema,
  paymentStatusSchema,
  reportVisibilitySchema,
  severitySchema,
} from "./enums.js";
import { canTransitionAuditStatus, listAllowedAuditTransitions } from "./state-transitions.js";

describe("domain enums", () => {
  it("accepts required audit statuses", () => {
    for (const status of ["pending", "running", "completed", "failed", "rejected", "timed_out"]) {
      expect(auditStatusSchema.parse(status)).toBe(status);
    }
  });

  it("accepts audit sources and modes", () => {
    expect(auditSourceSchema.parse("web")).toBe("web");
    expect(auditSourceSchema.parse("okx_a2mcp")).toBe("okx_a2mcp");
    expect(auditModeSchema.parse("passive_public")).toBe("passive_public");
    expect(auditModeSchema.parse("verified_active")).toBe("verified_active");
  });

  it("defaults visibility options and grades", () => {
    expect(reportVisibilitySchema.parse("unlisted")).toBe("unlisted");
    expect(gradeSchema.parse("A")).toBe("A");
    expect(severitySchema.parse("critical")).toBe("critical");
    expect(paymentStatusSchema.parse("not_required")).toBe("not_required");
  });

  it("rejects unknown enum values", () => {
    expect(() => auditStatusSchema.parse("done")).toThrow();
    expect(() => gradeSchema.parse("E")).toThrow();
  });
});

describe("audit state transitions", () => {
  it("allows pending → running and running → completed", () => {
    expect(canTransitionAuditStatus("pending", "running")).toBe(true);
    expect(canTransitionAuditStatus("running", "completed")).toBe(true);
  });

  it("rejects completed → running and failed → completed", () => {
    expect(canTransitionAuditStatus("completed", "running")).toBe(false);
    expect(canTransitionAuditStatus("failed", "completed")).toBe(false);
    expect(canTransitionAuditStatus("rejected", "running")).toBe(false);
  });

  it("lists allowed transitions", () => {
    expect(listAllowedAuditTransitions("pending")).toEqual(["running", "rejected"]);
    expect(listAllowedAuditTransitions("completed")).toEqual([]);
  });
});
