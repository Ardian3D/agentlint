import { describe, expect, it } from "vitest";
import {
  humanizeCategory,
  isOptionalImprovement,
  publicHandleLogPrefix,
  publicTerminalMessage,
  severityPresentationLabel,
  toPublicProductStatus,
} from "./public-presentation.js";

describe("public presentation", () => {
  it("labels info severity as optional improvement", () => {
    expect(severityPresentationLabel("info")).toBe("Optional improvement");
    expect(isOptionalImprovement("info")).toBe(true);
    expect(isOptionalImprovement("high")).toBe(false);
  });

  it("maps audit statuses to product statuses", () => {
    expect(toPublicProductStatus("pending")).toBe("processing");
    expect(toPublicProductStatus("running")).toBe("processing");
    expect(toPublicProductStatus("completed")).toBe("completed");
    expect(toPublicProductStatus("rejected")).toBe("rejected");
    expect(toPublicProductStatus("timed_out")).toBe("timed_out");
    expect(toPublicProductStatus("failed")).toBe("failed");
  });

  it("provides honest terminal messages without internals", () => {
    expect(publicTerminalMessage("rejected")).toMatch(/public-target safety/i);
    expect(publicTerminalMessage("timed_out")).toMatch(/time limit/i);
    expect(publicTerminalMessage("failed")).toMatch(/could not be completed/i);
  });

  it("humanizes categories and never logs full handles", () => {
    expect(humanizeCategory("api_correctness")).toBe("API correctness");
    const prefix = publicHandleLogPrefix("abcdefghijklmnopqrstuv");
    expect(prefix).not.toContain("abcdefghijklmnopqrstuv");
    expect(prefix.length).toBeLessThan(20);
  });
});
