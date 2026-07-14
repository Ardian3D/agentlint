import { describe, expect, it } from "vitest";
import {
  isValidPublicHandle,
  parseSafeProductRelativeUrl,
  resolveNavigationTarget,
} from "./safe-product-url";

describe("safe product URLs + public handles", () => {
  it("accepts opaque backend handle format (base64url, 22 chars)", () => {
    expect(isValidPublicHandle("5ZePsJxndHPh27xrD2kg7A")).toBe(true);
    expect(isValidPublicHandle("2epgY7ipCqdBVid27_KhVg")).toBe(true);
    expect(isValidPublicHandle("uvmKa4lW4unpxEx9UN1w-g")).toBe(true);
  });

  it("accepts underscore/hyphen URL-safe handles", () => {
    expect(isValidPublicHandle("abcdefghijklmnop_qrs")).toBe(true);
    expect(isValidPublicHandle("abcdefghijklmnop-qrs")).toBe(true);
  });

  it("rejects internal audit UUID as public handle", () => {
    expect(isValidPublicHandle("11111111-1111-4111-8111-111111111111")).toBe(false);
  });

  it("rejects requirementId as public handle", () => {
    expect(isValidPublicHandle("req_EAGLokflSfABCDEF")).toBe(false);
  });

  it("rejects short or empty handles", () => {
    expect(isValidPublicHandle("short")).toBe(false);
    expect(isValidPublicHandle("")).toBe(false);
    expect(isValidPublicHandle(null)).toBe(false);
  });

  it("parses relative audit/report product paths", () => {
    expect(parseSafeProductRelativeUrl("/audits/5ZePsJxndHPh27xrD2kg7A", "audit")).toBe(
      "/audits/5ZePsJxndHPh27xrD2kg7A",
    );
    expect(parseSafeProductRelativeUrl("/reports/5ZePsJxndHPh27xrD2kg7A", "report")).toBe(
      "/reports/5ZePsJxndHPh27xrD2kg7A",
    );
  });

  it("reduces absolute product URLs to relative paths (host discarded)", () => {
    expect(
      parseSafeProductRelativeUrl("http://localhost:3000/audits/5ZePsJxndHPh27xrD2kg7A", "audit"),
    ).toBe("/audits/5ZePsJxndHPh27xrD2kg7A");
  });

  it("rejects open redirects / query / fragment / traversal", () => {
    expect(parseSafeProductRelativeUrl("https://evil.example/phish")).toBeNull();
    expect(parseSafeProductRelativeUrl("//evil.example/audits/5ZePsJxndHPh27xrD2kg7A")).toBeNull();
    expect(parseSafeProductRelativeUrl("/audits/5ZePsJxndHPh27xrD2kg7A?x=1")).toBeNull();
    expect(parseSafeProductRelativeUrl("/audits/5ZePsJxndHPh27xrD2kg7A#frag")).toBeNull();
    expect(parseSafeProductRelativeUrl("/audits/../etc/passwd")).toBeNull();
  });

  it("resolveNavigationTarget prefers server statusUrl/reportUrl", () => {
    expect(
      resolveNavigationTarget({
        navigateTo: "audit",
        statusUrl: "/audits/5ZePsJxndHPh27xrD2kg7A",
        publicHandle: "otherhandle000000001",
      }),
    ).toBe("/audits/5ZePsJxndHPh27xrD2kg7A");
    expect(
      resolveNavigationTarget({
        navigateTo: "report",
        reportUrl: "/reports/5ZePsJxndHPh27xrD2kg7A",
        publicHandle: "5ZePsJxndHPh27xrD2kg7A",
      }),
    ).toBe("/reports/5ZePsJxndHPh27xrD2kg7A");
  });

  it("resolveNavigationTarget never uses requirementId or UUID", () => {
    expect(
      resolveNavigationTarget({
        navigateTo: "audit",
        publicHandle: "req_EAGLokflSfABCDEF",
      }),
    ).toBeNull();
    expect(
      resolveNavigationTarget({
        navigateTo: "audit",
        publicHandle: "11111111-1111-4111-8111-111111111111",
      }),
    ).toBeNull();
  });
});
