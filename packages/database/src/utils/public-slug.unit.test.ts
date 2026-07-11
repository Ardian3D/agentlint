import { describe, expect, it } from "vitest";
import {
  BADGE_TOKEN_BYTES,
  PUBLIC_SLUG_BYTES,
  entropyBitsFromByteLength,
  generateBadgeToken,
  generatePublicSlug,
} from "./public-slug.js";

describe("public slug and tokens", () => {
  it("generates unguessable public slugs with >= 128 bits entropy", () => {
    expect(entropyBitsFromByteLength(PUBLIC_SLUG_BYTES)).toBeGreaterThanOrEqual(128);
    const slug = generatePublicSlug();
    expect(slug.length).toBeGreaterThanOrEqual(22);
    expect(slug).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(generatePublicSlug()).not.toBe(generatePublicSlug());
  });

  it("generates badge tokens with >= 192 bits entropy", () => {
    expect(entropyBitsFromByteLength(BADGE_TOKEN_BYTES)).toBeGreaterThanOrEqual(192);
    const token = generateBadgeToken();
    expect(token.length).toBeGreaterThanOrEqual(30);
  });
});
