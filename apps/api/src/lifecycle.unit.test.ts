import { describe, expect, it } from "vitest";
import { parseStartWorkers, ProcessLifecycle } from "./lifecycle.js";

describe("ProcessLifecycle", () => {
  it("starts as starting and is not ready", () => {
    const life = new ProcessLifecycle();
    expect(life.getState()).toBe("starting");
    expect(life.isReady()).toBe(false);
  });

  it("becomes ready after markRunning", () => {
    const life = new ProcessLifecycle();
    life.markRunning();
    expect(life.getState()).toBe("running");
    expect(life.isReady()).toBe(true);
  });

  it("beginDrain is idempotent and drops readiness", () => {
    const life = new ProcessLifecycle();
    life.markRunning();
    expect(life.beginDrain()).toBe(true);
    expect(life.isReady()).toBe(false);
    expect(life.getState()).toBe("draining");
    expect(life.beginDrain()).toBe(false);
  });

  it("runOnce executes shutdown body once under concurrent callers", async () => {
    const life = new ProcessLifecycle();
    life.markRunning();
    let runs = 0;
    const body = async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 20));
    };
    await Promise.all([life.runOnce(body), life.runOnce(body), life.runOnce(body)]);
    expect(runs).toBe(1);
    expect(life.getState()).toBe("stopped");
    expect(life.isReady()).toBe(false);
  });
});

describe("parseStartWorkers", () => {
  it("defaults to true when unset", () => {
    expect(parseStartWorkers({})).toBe(true);
  });

  it("parses falsey values", () => {
    expect(parseStartWorkers({ START_WORKERS: "false" })).toBe(false);
    expect(parseStartWorkers({ START_WORKERS: "0" })).toBe(false);
    expect(parseStartWorkers({ START_WORKERS: "off" })).toBe(false);
  });

  it("parses truthy values", () => {
    expect(parseStartWorkers({ START_WORKERS: "true" })).toBe(true);
    expect(parseStartWorkers({ START_WORKERS: "1" })).toBe(true);
  });
});
