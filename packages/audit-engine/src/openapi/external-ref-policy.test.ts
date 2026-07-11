import { describe, expect, it } from "vitest";
import { TargetSafetyErrorCode } from "../target-guard/errors.js";
import { assertOpenApiDocumentRefsSafe, assertOpenApiRefAllowed } from "./external-ref-policy.js";

describe("OpenAPI external ref policy", () => {
  it("allows same-document JSON pointer refs", () => {
    expect(() => assertOpenApiRefAllowed("#/components/schemas/Pet")).not.toThrow();
  });

  it("rejects http(s) external refs", () => {
    expect(() => assertOpenApiRefAllowed("https://evil.example.com/schema.json")).toThrow(
      expect.objectContaining({ code: TargetSafetyErrorCode.OPENAPI_EXTERNAL_REF_NOT_ALLOWED }),
    );
    expect(() => assertOpenApiRefAllowed("http://evil.example.com/x")).toThrow();
  });

  it("rejects file:// refs", () => {
    expect(() => assertOpenApiRefAllowed("file:///etc/passwd")).toThrow(
      expect.objectContaining({ code: TargetSafetyErrorCode.OPENAPI_EXTERNAL_REF_NOT_ALLOWED }),
    );
  });

  it("rejects relative external paths", () => {
    expect(() => assertOpenApiRefAllowed("./schemas/pet.json")).toThrow();
    expect(() => assertOpenApiRefAllowed("../secret.json")).toThrow();
  });

  it("walks document and rejects nested external refs", () => {
    expect(() =>
      assertOpenApiDocumentRefsSafe({
        components: {
          schemas: {
            A: { $ref: "#/components/schemas/B" },
            B: { type: "object" },
            C: { $ref: "https://remote.example/x.json" },
          },
        },
      }),
    ).toThrow(/External OpenAPI/);
  });

  it("allows document with only internal refs", () => {
    expect(() =>
      assertOpenApiDocumentRefsSafe({
        paths: {
          "/x": {
            get: {
              responses: {
                "200": { $ref: "#/components/responses/Ok" },
              },
            },
          },
        },
        components: { responses: { Ok: { description: "ok" } } },
      }),
    ).not.toThrow();
  });
});
