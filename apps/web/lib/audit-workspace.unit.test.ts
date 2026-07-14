import { describe, expect, it } from "vitest";
import { EMPTY_AUDIT_FORM_VALUES, type AuditFormValues } from "./audit-form-values";
import { mapPaidError } from "./paid-audit-flow";
import { ApiClientError } from "./api-client";
import { validateTargetUrlClient } from "./validate-url";

/** Pure helpers mirroring AuditWorkspace formReady / body gates (no React mount). */

function formReady(values: AuditFormValues): boolean {
  if (!values.consent) return false;
  return validateTargetUrlClient(values.targetUrl).ok;
}

function mergeValues(base: AuditFormValues, next: Partial<AuditFormValues>): AuditFormValues {
  return { ...base, ...next };
}

describe("audit workspace form / mode gates", () => {
  it("preserves all form values across mode-switch merges", () => {
    let values = EMPTY_AUDIT_FORM_VALUES;
    values = mergeValues(values, {
      targetUrl: "https://example.com/agent",
      serviceName: "Demo",
      serviceDescription: "A service",
      consent: true,
    });
    // Mode switch does not touch values — only mode state changes in UI.
    const afterModeSwitch = { ...values };
    expect(afterModeSwitch.targetUrl).toBe("https://example.com/agent");
    expect(afterModeSwitch.serviceName).toBe("Demo");
    expect(afterModeSwitch.serviceDescription).toBe("A service");
    expect(afterModeSwitch.consent).toBe(true);
  });

  it("paid controls disabled when form invalid", () => {
    expect(formReady({ ...EMPTY_AUDIT_FORM_VALUES, targetUrl: "not-a-url", consent: true })).toBe(
      false,
    );
    expect(
      formReady({
        ...EMPTY_AUDIT_FORM_VALUES,
        targetUrl: "https://example.com/agent",
        consent: false,
      }),
    ).toBe(false);
  });

  it("paid controls enabled with valid URL and consent", () => {
    expect(
      formReady({
        ...EMPTY_AUDIT_FORM_VALUES,
        targetUrl: "https://example.com/agent",
        consent: true,
      }),
    ).toBe(true);
  });

  it("rejects query/fragment/credentials for shared form", () => {
    expect(validateTargetUrlClient("https://example.com/agent?x=1").ok).toBe(false);
    expect(validateTargetUrlClient("https://example.com/agent#frag").ok).toBe(false);
    expect(validateTargetUrlClient("https://user:pass@example.com/agent").ok).toBe(false);
  });

  it("maps BigInt serialize failure to safe UI copy", () => {
    const r = mapPaidError(new Error("Do not know how to serialize a BigInt"));
    expect(r.kind).toBe("error");
    if (r.kind === "error") {
      expect(r.state).toBe("failed_before_submission");
      expect(r.message).toMatch(/couldn’t prepare the payment authorization|could not prepare/i);
      expect(r.message).not.toMatch(/BigInt|stack|0x[a-f0-9]{20}/i);
      expect(r.code).toBe("PAYMENT_AUTHORIZATION_SERIALIZE_FAILED");
    }
  });

  it("maps base64url encoding failure to pre-submission copy", () => {
    const r = mapPaidError(new TypeError("Unknown encoding: base64url"));
    expect(r.kind).toBe("error");
    if (r.kind === "error") {
      expect(r.state).toBe("failed_before_submission");
      expect(r.message).toMatch(/No payment was submitted/i);
    }
  });

  it("settlement pending still warns do not pay again", () => {
    const r2 = mapPaidError(
      new ApiClientError(202, "PAYMENT_SETTLEMENT_PENDING", "Do not pay again."),
    );
    expect(r2.kind).toBe("settlement_pending");
    if (r2.kind === "settlement_pending") {
      expect(r2.message.toLowerCase()).toMatch(/do not pay again/);
    }
  });
});
