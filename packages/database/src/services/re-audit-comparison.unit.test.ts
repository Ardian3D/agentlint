import { describe, expect, it } from "vitest";
import { compareAudits } from "./re-audit-comparison-service.js";

describe("re-audit comparison", () => {
  it("computes score delta and finding key sets", () => {
    const result = compareAudits(
      { id: "curr", overallScore: 80 },
      [{ findingKey: "a" }, { findingKey: "c" }],
      { id: "prev", overallScore: 70 },
      [{ findingKey: "a" }, { findingKey: "b" }],
    );
    expect(result.scoreDelta).toBe(10);
    expect(result.previousAuditId).toBe("prev");
    expect(result.resolvedFindingKeys).toEqual(["b"]);
    expect(result.newFindingKeys).toEqual(["c"]);
    expect(result.unchangedFindingKeys).toEqual(["a"]);
  });

  it("handles missing previous audit", () => {
    const result = compareAudits({ id: "curr", overallScore: 50 }, [{ findingKey: "x" }], null, []);
    expect(result.previousAuditId).toBeNull();
    expect(result.scoreDelta).toBeNull();
    expect(result.newFindingKeys).toEqual(["x"]);
  });
});
