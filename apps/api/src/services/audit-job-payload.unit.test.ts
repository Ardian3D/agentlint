import { describe, expect, it } from "vitest";
import {
  FORBIDDEN_AUDIT_JOB_FIELDS,
  assertSafeSerializedJob,
  auditJobPayloadSchema,
  parseAuditJobPayload,
  serializeAuditJobPayload,
} from "./audit-job-payload.js";

describe("audit job payload schema (architecture)", () => {
  it("accepts safe identifiers only", () => {
    const job = parseAuditJobPayload({
      schemaVersion: "audit-job-v2",
      auditId: "11111111-1111-4111-8111-111111111111",
      attempt: 0,
      enqueuedAt: new Date().toISOString(),
    });
    expect(job.auditId).toMatch(/^[0-9a-f-]{36}$/i);
    const serialized = serializeAuditJobPayload(job);
    assertSafeSerializedJob(serialized);
    expect(serialized).not.toMatch(/https?:\/\//i);
    expect(serialized).not.toContain("?");
  });

  it("rejects URL / request body / query fields on schema", () => {
    for (const field of [
      "requestUrl",
      "displayUrl",
      "targetUrl",
      "query",
      "body",
      "serviceDescription",
      "serviceName",
      "hostname",
    ] as const) {
      expect(() =>
        parseAuditJobPayload({
          schemaVersion: "audit-job-v2",
          auditId: "11111111-1111-4111-8111-111111111111",
          attempt: 0,
          enqueuedAt: new Date().toISOString(),
          [field]: field === "body" ? { a: 1 } : "https://example.com/?api_key=secret-value",
        }),
      ).toThrow();
    }
  });

  it("strict schema has no URL-bearing keys", () => {
    const shape = auditJobPayloadSchema.shape;
    const keys = Object.keys(shape);
    expect(keys).toEqual(
      expect.arrayContaining(["schemaVersion", "auditId", "attempt", "enqueuedAt"]),
    );
    for (const forbidden of FORBIDDEN_AUDIT_JOB_FIELDS) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it("serialized job never contains http(s), query, credentials, or service description", () => {
    const serialized = serializeAuditJobPayload({
      schemaVersion: "audit-job-v2",
      auditId: "22222222-2222-4222-8222-222222222222",
      attempt: 1,
      enqueuedAt: "2026-07-13T00:00:00.000Z",
      requestId: "req-abc",
    });
    expect(serialized).not.toMatch(/https?:\/\//i);
    expect(serialized).not.toMatch(/[?&][^=]+=/);
    expect(serialized).not.toMatch(/password|credential|api_key/i);
    expect(serialized).not.toContain("serviceDescription");
    expect(serialized).not.toContain("serviceName");
    assertSafeSerializedJob(serialized);
  });
});
