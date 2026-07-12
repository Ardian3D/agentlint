import { describe, expect, it } from "vitest";
import {
  isTerminalAuditStatus,
  nextPollDelay,
  pollReducer,
  POLL_INITIAL_DELAY_MS,
} from "./polling";

describe("polling", () => {
  it("uses bounded delays", () => {
    expect(nextPollDelay(0)).toBeGreaterThanOrEqual(POLL_INITIAL_DELAY_MS);
    expect(nextPollDelay(100)).toBeLessThanOrEqual(8_000);
  });

  it("stops on terminal status", () => {
    let state = pollReducer({ kind: "idle" }, { type: "start" });
    state = pollReducer(state, {
      type: "tick_ok",
      status: "completed",
      terminal: true,
    });
    expect(state.kind).toBe("terminal");
  });

  it("detects terminal statuses", () => {
    expect(isTerminalAuditStatus("completed")).toBe(true);
    expect(isTerminalAuditStatus("processing")).toBe(false);
    expect(isTerminalAuditStatus("pending")).toBe(false);
  });
});
