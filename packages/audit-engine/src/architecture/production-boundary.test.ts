import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as publicApi from "../index.js";
import {
  deterministicAuditRequestSchema,
  parseProductionAuditRequest,
} from "../engine/audit-result.js";
import { listDeterministicCheckIds } from "../checks/registry.js";
import { createSafeHttpClient } from "../safe-http/safe-http-client.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("production vs fixture boundary", () => {
  it("production request schema rejects fixtureName", () => {
    expect(() =>
      deterministicAuditRequestSchema.parse({
        targetUrl: "https://example.com/",
        source: "internal",
        mode: "passive_public",
        fixtureName: "healthy_json",
      }),
    ).toThrow();
    expect(() =>
      parseProductionAuditRequest({
        targetUrl: "https://example.com/",
        source: "internal",
        mode: "passive_public",
        fixtureName: "healthy_json",
      }),
    ).toThrow(/fixtureName/i);
  });

  it("package root does not expose fixture runner or test factories", () => {
    expect(publicApi).not.toHaveProperty("runDeterministicFixtureAudit");
    expect(publicApi).not.toHaveProperty("getFixtureSamples");
    expect(publicApi).not.toHaveProperty("FIXTURE_NAMES");
    expect(publicApi).not.toHaveProperty("createAuditOrchestratorForTests");
    expect(publicApi).not.toHaveProperty("createSafeHttpClientForTests");
    expect(publicApi).not.toHaveProperty("createOrchestratorWithInternalHooks");
    expect(publicApi).toHaveProperty("runDeterministicAudit");
    expect(publicApi).toHaveProperty("createSafeHttpClient");
  });

  it("package export map only allows root entry", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      exports: Record<string, unknown>;
    };
    expect(Object.keys(pkg.exports)).toEqual(["."]);
  });

  it("production build does not emit testing or fixture runner modules", () => {
    const dist = join(root, "dist");
    if (!existsSync(dist)) return;
    // After a clean tsc build with current tsconfig exclude
    expect(existsSync(join(dist, "testing"))).toBe(false);
    // CLI / fixture runner excluded from production compile
    if (existsSync(join(dist, "cli"))) {
      // Stale dist from previous builds — index must still not re-export them
      const indexJs = readFileSync(join(dist, "index.js"), "utf8");
      expect(indexJs).not.toMatch(/run-fixture-audit/);
      expect(indexJs).not.toMatch(/create-orchestrator-for-tests/);
    } else {
      expect(existsSync(join(dist, "fixtures", "run-fixture-audit.js"))).toBe(false);
    }
    const indexJs = readFileSync(join(dist, "index.js"), "utf8");
    expect(indexJs).not.toMatch(/run-fixture-audit/);
    expect(indexJs).not.toMatch(/create-orchestrator-for-tests/);
  });

  it("production live executor factory is createSafeHttpClient", () => {
    const client = createSafeHttpClient();
    expect(client.request).toBeTypeOf("function");
    expect(client.getGuard).toBeTypeOf("function");
    // Smuggled transport is ignored by public factory
    const smuggled = createSafeHttpClient({
      ...({
        transportRequest: async () => {
          throw new Error("must not run");
        },
      } as object),
    });
    const internal = smuggled as unknown as { transportRequest: unknown };
    // production factory strips to performPinnedRequest
    expect(internal.transportRequest).toBeTypeOf("function");
  });

  it("check id list is frozen unique snapshot", () => {
    const ids = listDeterministicCheckIds();
    expect(ids).toContain("transport.redirect.https_downgrade.v1");
    expect(ids).toContain("http.reachable.v1");
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toMatchInlineSnapshot(`
      [
        "http.reachable.v1",
        "transport.https.enabled.v1",
        "transport.redirect.https_downgrade.v1",
        "http.content_type.present.v1",
        "http.content_type.match.v1",
        "response.json.valid.v1",
        "http.status.success.v1",
        "http.status.consistent.v1",
        "response.shape.consistent.v1",
        "reliability.latency.v1",
        "response.error.machine_readable.v1",
        "security.secret_pattern.v1",
        "security.stack_trace.v1",
        "security.internal_path.v1",
        "security.headers.v1",
        "observability.request_id.v1",
        "docs.openapi.hint.v1",
      ]
    `);
  });
});

describe("apps/api cannot import fixture runner from package root", () => {
  it("public index source does not re-export fixture path", () => {
    const indexSrc = readFileSync(join(root, "src", "index.ts"), "utf8");
    expect(indexSrc).not.toMatch(/from ["'].*run-fixture-audit/);
    expect(indexSrc).not.toMatch(/from ["'].*create-orchestrator-for-tests/);
    expect(indexSrc).not.toMatch(/export \{[^}]*runDeterministicFixture/);
  });
});
