import { describe, expect, it } from "vitest";
import {
  LOCAL_DEV_PERSISTENCE_HASH_SECRET,
  assertPersistenceHashSecret,
} from "./persistence-hash-secret.js";

describe("assertPersistenceHashSecret", () => {
  it("accepts explicit local development secret", () => {
    const result = assertPersistenceHashSecret(LOCAL_DEV_PERSISTENCE_HASH_SECRET, "development");
    expect(result.secret).toBe(LOCAL_DEV_PERSISTENCE_HASH_SECRET);
    expect(result.warning).toMatch(/development-only/i);
  });

  it("rejects empty secret in development", () => {
    expect(() => assertPersistenceHashSecret("", "development")).toThrow(/must not be empty/i);
    expect(() => assertPersistenceHashSecret(undefined, "development")).toThrow(
      /must not be empty/i,
    );
  });

  it("requires secret in production", () => {
    expect(() => assertPersistenceHashSecret(undefined, "production")).toThrow(
      /required in production/i,
    );
  });

  it("rejects placeholder secrets in production", () => {
    expect(() => assertPersistenceHashSecret("change-me", "production")).toThrow();
    expect(() =>
      assertPersistenceHashSecret(LOCAL_DEV_PERSISTENCE_HASH_SECRET, "production"),
    ).toThrow(/placeholder|development-only/i);
  });

  it("rejects short secrets in production", () => {
    expect(() => assertPersistenceHashSecret("short-but-not-placeholder-xx", "production")).toThrow(
      /at least 32/i,
    );
  });

  it("accepts a strong production secret", () => {
    const secret = "prod-persistence-hash-secret-value-32b-min!!";
    expect(secret.length).toBeGreaterThanOrEqual(32);
    const result = assertPersistenceHashSecret(secret, "production");
    expect(result.secret).toBe(secret);
    expect(result.warning).toBeUndefined();
  });

  it("requires an explicit test secret", () => {
    expect(() => assertPersistenceHashSecret(undefined, "test")).toThrow(/required in test/i);
    const result = assertPersistenceHashSecret("test-persistence-hash-secret", "test");
    expect(result.secret).toBe("test-persistence-hash-secret");
  });

  it("rejects weak placeholders in test", () => {
    expect(() => assertPersistenceHashSecret("change-me", "test")).toThrow(/placeholder/i);
  });
});
