/**
 * Multi-instance control visibility: two OperationsService + two DB clients, shared Postgres.
 * Proves pause is immediately visible without 2s cache window on security gates.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "../../db.js";
import { createLogger } from "../../logger.js";
import { OperationsService } from "./operations-service.js";

const dbUrl =
  process.env.API_TEST_DATABASE_URL ??
  process.env.TEST_DATABASE_URL ??
  "postgresql://agentlint:agentlint@127.0.0.1:5432/agentlint_api_test";

describe("Phase 8 multi-instance operational controls", () => {
  const logger = createLogger("silent");
  const dbA = createDatabaseClient(dbUrl);
  const dbB = createDatabaseClient(dbUrl);
  // Intentionally long cache TTL to prove gates bypass cache
  const opsA = new OperationsService({ db: dbA, logger, cacheTtlMs: 60_000 });
  const opsB = new OperationsService({ db: dbB, logger, cacheTtlMs: 60_000 });

  beforeAll(async () => {
    await opsA.init();
    await opsB.init();
    const c = await opsA.getControls({ bypassCache: true });
    await opsA.updateControls({
      expectedVersion: c.version,
      patch: {
        acceptNewFreeAudits: true,
        acceptNewPaidAudits: true,
        paymentIntakeEnabled: true,
        executeQueuedAudits: true,
      },
      operatorLabel: "multi-instance-setup",
    });
    // Warm B cache with allow-state
    await opsB.getControls();
  });

  afterAll(async () => {
    try {
      const c = await opsA.getControls({ bypassCache: true });
      await opsA.updateControls({
        expectedVersion: c.version,
        patch: {
          acceptNewFreeAudits: true,
          acceptNewPaidAudits: true,
          paymentIntakeEnabled: true,
          executeQueuedAudits: true,
        },
        operatorLabel: "multi-instance-teardown",
      });
    } catch {
      // ignore
    }
    await dbA.close();
    await dbB.close();
  });

  it("instance B immediately observes free intake pause from instance A", async () => {
    // Warm B allow cache
    const warm = await opsB.assertFreeIntakeAllowed();
    expect(warm.allowed).toBe(true);

    const c = await opsA.getControls({ bypassCache: true });
    const paused = await opsA.updateControls({
      expectedVersion: c.version,
      patch: { acceptNewFreeAudits: false, maintenanceMessage: "paused multi" },
      operatorLabel: "multi-instance-a",
    });
    expect(paused.ok).toBe(true);

    // Immediate — no sleep — B must deny (bypassCache on gate)
    const check = await opsB.assertFreeIntakeAllowed();
    expect(check.allowed).toBe(false);

    if (paused.ok) {
      await opsA.updateControls({
        expectedVersion: paused.controls.version,
        patch: { acceptNewFreeAudits: true, maintenanceMessage: null },
        operatorLabel: "multi-instance-a",
      });
    }
  });

  it("instance B immediately observes paid intake pause from instance A", async () => {
    await opsB.assertPaidIntakeAllowed();
    const c = await opsA.getControls({ bypassCache: true });
    const paused = await opsA.updateControls({
      expectedVersion: c.version,
      patch: { acceptNewPaidAudits: false },
      operatorLabel: "multi-instance-a",
    });
    expect(paused.ok).toBe(true);
    const check = await opsB.assertPaidIntakeAllowed();
    expect(check.allowed).toBe(false);
    if (paused.ok) {
      await opsA.updateControls({
        expectedVersion: paused.controls.version,
        patch: { acceptNewPaidAudits: true },
        operatorLabel: "multi-instance-a",
      });
    }
  });

  it("execution pause is immediately visible across instances", async () => {
    const c = await opsA.getControls({ bypassCache: true });
    const paused = await opsA.updateControls({
      expectedVersion: c.version,
      patch: { executeQueuedAudits: false },
      operatorLabel: "multi-instance-a",
    });
    expect(paused.ok).toBe(true);
    expect(await opsB.isExecutionEnabled()).toBe(false);
    if (paused.ok) {
      await opsA.updateControls({
        expectedVersion: paused.controls.version,
        patch: { executeQueuedAudits: true },
        operatorLabel: "multi-instance-a",
      });
    }
  });
});
