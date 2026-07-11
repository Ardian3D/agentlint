import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";

const EXTERNAL_REF_SCHEMES = /^(https?:|file:|ftp:|data:|jar:)/i;

/**
 * Phase 3 policy helper for OpenAPI / JSON Schema references.
 * External HTTP(S) and file references are rejected by default.
 * Only same-document JSON Pointer refs (`#/...`) are allowed.
 */
export function assertOpenApiRefAllowed(ref: string): void {
  const value = ref.trim();
  if (!value) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.OPENAPI_EXTERNAL_REF_NOT_ALLOWED,
      "Empty $ref is not allowed",
    );
  }

  // Same-document JSON Pointer
  if (value.startsWith("#")) {
    return;
  }

  // Relative path without scheme still considered external file resolution risk
  if (EXTERNAL_REF_SCHEMES.test(value) || value.includes("://") || value.startsWith("file:")) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.OPENAPI_EXTERNAL_REF_NOT_ALLOWED,
      "External OpenAPI $ref is not allowed",
      { refKind: value.startsWith("file:") ? "file" : "remote" },
    );
  }

  // Bare relative paths (./schemas/x.json) — disabled until Phase 4 + guard path
  throw new TargetSafetyError(
    TargetSafetyErrorCode.OPENAPI_EXTERNAL_REF_NOT_ALLOWED,
    "Relative external OpenAPI $ref is not allowed; use inline or same-document #/ pointers only",
  );
}

/**
 * Walk a JSON document for `$ref` keys and enforce the policy.
 * Does not fetch anything.
 */
export function assertOpenApiDocumentRefsSafe(document: unknown): void {
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.$ref === "string") {
      assertOpenApiRefAllowed(obj.$ref);
    }
    for (const value of Object.values(obj)) {
      visit(value);
    }
  };
  visit(document);
}
