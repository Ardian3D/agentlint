import { describe, expect, it } from "vitest";
import { createErrorEnvelope, errorEnvelopeSchema } from "./errors.js";

describe("createErrorEnvelope", () => {
  it("builds a valid error envelope", () => {
    const envelope = createErrorEnvelope(
      "INVALID_REQUEST",
      "The request body is invalid.",
      "req-123",
      { field: "targetUrl" },
    );

    expect(envelope.error.code).toBe("INVALID_REQUEST");
    expect(envelope.meta.requestId).toBe("req-123");
    expect(errorEnvelopeSchema.safeParse(envelope).success).toBe(true);
  });
});
