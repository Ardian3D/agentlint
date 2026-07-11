import { describe, expect, it } from "vitest";
import { HttpError } from "./middleware/error-handler.js";

describe("HttpError", () => {
  it("stores status and machine code", () => {
    const err = new HttpError(422, "SCHEMA_INVALID", "Schema is invalid");
    expect(err.statusCode).toBe(422);
    expect(err.code).toBe("SCHEMA_INVALID");
    expect(err.message).toBe("Schema is invalid");
  });
});
