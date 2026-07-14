import { describe, expect, it } from "vitest";
import {
  buildCanonicalPaidBody,
  createPaymentSession,
  fingerprintPaidBody,
  generatePaymentIdempotencyKey,
  isPaymentFormLocked,
  isSessionObsolete,
  resolvePaymentSessionAction,
  sessionMatchesForm,
  SESSION_OBSOLETE_MESSAGE,
} from "./payment-session";
import type { AuditFormValues } from "./audit-form-values";

const baseForm = (over: Partial<AuditFormValues> = {}): AuditFormValues => ({
  targetUrl: "https://api.example.com/agent",
  serviceName: "Demo",
  serviceDescription: "desc",
  consent: true,
  ...over,
});

describe("payment session lifecycle", () => {
  it("builds canonical body with omitted empty optionals", () => {
    const built = buildCanonicalPaidBody(baseForm({ serviceName: "  ", serviceDescription: "" }));
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.body).toEqual({
      targetUrl: "https://api.example.com/agent",
      reportVisibility: "unlisted",
    });
    expect(built.body.serviceName).toBeUndefined();
    expect(built.fingerprint).toBe(
      fingerprintPaidBody({
        targetUrl: "https://api.example.com/agent",
        reportVisibility: "unlisted",
      }),
    );
  });

  it("trims optionals and normalizes target consistently", () => {
    const a = buildCanonicalPaidBody(
      baseForm({
        targetUrl: "  https://api.example.com/agent  ",
        serviceName: "  Name  ",
      }),
    );
    const b = buildCanonicalPaidBody(
      baseForm({
        targetUrl: "https://api.example.com/agent",
        serviceName: "Name",
      }),
    );
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.body).toEqual(b.body);
  });

  it("new target after prior unsubmitted challenge invalidates session (new key required)", () => {
    const first = buildCanonicalPaidBody(baseForm());
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const keyA = "key-a-1111-2222-3333";
    const session = createPaymentSession({
      idempotencyKey: keyA,
      body: first.body,
      requirementId: "req_old_challenge",
    });
    const changed = baseForm({ targetUrl: "https://other.example.com/v1" });
    expect(isSessionObsolete(session, changed)).toBe(true);
    expect(sessionMatchesForm(session, changed)).toBe(false);

    const second = buildCanonicalPaidBody(changed);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const keyB = generatePaymentIdempotencyKey();
    expect(keyB).not.toBe(keyA);
    const next = createPaymentSession({ idempotencyKey: keyB, body: second.body });
    expect(next.idempotencyKey).not.toBe(session.idempotencyKey);
    expect(next.bodyFingerprint).not.toBe(session.bodyFingerprint);
  });

  it("previous key is not reused for a changed body fingerprint", () => {
    const a = buildCanonicalPaidBody(baseForm());
    const b = buildCanonicalPaidBody(baseForm({ serviceName: "Other" }));
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.fingerprint).not.toBe(b.fingerprint);
    const session = createPaymentSession({
      idempotencyKey: "same-stale-key",
      body: a.body,
    });
    // Caller must create a new session when fingerprints differ.
    expect(session.bodyFingerprint === b.fingerprint).toBe(false);
  });

  it("challenge and signed retry use the same immutable body", () => {
    const built = buildCanonicalPaidBody(baseForm());
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const session = createPaymentSession({
      idempotencyKey: "k1",
      body: built.body,
    });
    // Live form mutates — session body must stay frozen.
    const mutatedForm = baseForm({ serviceName: "MUTATED" });
    expect(sessionMatchesForm(session, mutatedForm)).toBe(false);
    expect(session.canonicalBody).toEqual(built.body);
    expect(session.canonicalBody.serviceName).toBe("Demo");
  });

  it("form change after challenge invalidates; after signature does not obsolete for reset path", () => {
    const built = buildCanonicalPaidBody(baseForm());
    if (!built.ok) return;
    const open = createPaymentSession({
      idempotencyKey: "k1",
      body: built.body,
      signatureSubmitted: false,
    });
    expect(isSessionObsolete(open, baseForm({ targetUrl: "https://x.example.com" }))).toBe(true);

    const locked = createPaymentSession({
      idempotencyKey: "k1",
      body: built.body,
      signatureSubmitted: true,
    });
    // Not "obsolete" for reset UI — form is locked instead.
    expect(isSessionObsolete(locked, baseForm({ targetUrl: "https://x.example.com" }))).toBe(false);
    expect(
      isPaymentFormLocked({
        signatureSubmitted: true,
        pollActive: false,
        payState: "verifying",
      }),
    ).toBe(true);
  });

  it("pending/settled session action is restore_only (no reset)", () => {
    expect(
      resolvePaymentSessionAction({
        payState: "settlement_pending",
        pollActive: true,
        sessionObsolete: false,
      }).kind,
    ).toBe("restore_only");
    expect(
      resolvePaymentSessionAction({
        payState: "settled",
        pollActive: false,
        sessionObsolete: false,
      }).kind,
    ).toBe("restore_only");
    expect(
      resolvePaymentSessionAction({
        payState: "starting_audit",
        pollActive: false,
        sessionObsolete: true, // ignore obsolete when post-submit state
        errorCode: "IDEMPOTENCY_CONFLICT",
      }).kind,
    ).toBe("restore_only");
  });

  it("idempotency conflict → reset_session, not Try payment again", () => {
    const action = resolvePaymentSessionAction({
      payState: "failed_before_submission",
      pollActive: false,
      sessionObsolete: false,
      errorCode: "IDEMPOTENCY_CONFLICT",
      errorMessage: "Idempotency key was reused with a different request.",
    });
    expect(action.kind).toBe("reset_session");
    if (action.kind === "reset_session") {
      expect(action.label).toBe("Start a new payment session");
      expect(action.message).toMatch(/audit details changed/i);
    }
  });

  it("form change after challenge → reset_session copy", () => {
    const action = resolvePaymentSessionAction({
      payState: "idle",
      pollActive: false,
      sessionObsolete: true,
    });
    expect(action.kind).toBe("reset_session");
    if (action.kind === "reset_session") {
      expect(action.message).toContain("Start a new payment session");
    }
    expect(SESSION_OBSOLETE_MESSAGE).toMatch(/Audit details changed/i);
  });

  it("failed after submission without conflict does not offer reset (uncertain)", () => {
    expect(
      resolvePaymentSessionAction({
        payState: "failed_after_submission",
        pollActive: false,
        sessionObsolete: false,
        errorCode: "PAYMENT_SETTLEMENT_FAILED",
      }).kind,
    ).toBe("none");
  });

  it("failed before submission allows reset", () => {
    const action = resolvePaymentSessionAction({
      payState: "failed_before_submission",
      pollActive: false,
      sessionObsolete: false,
    });
    expect(action.kind).toBe("reset_session");
  });

  it("generatePaymentIdempotencyKey produces distinct keys", () => {
    const keys = new Set(Array.from({ length: 20 }, () => generatePaymentIdempotencyKey()));
    expect(keys.size).toBe(20);
  });

  it("session payload never includes signature fields", () => {
    const built = buildCanonicalPaidBody(baseForm());
    if (!built.ok) return;
    const session = createPaymentSession({
      idempotencyKey: "k",
      body: built.body,
      requirementId: "req_abc",
    });
    const json = JSON.stringify(session);
    expect(json).not.toMatch(/PAYMENT-SIGNATURE|authorization|walletSignature|facilitator/i);
    expect(session).toEqual({
      idempotencyKey: "k",
      canonicalBody: built.body,
      bodyFingerprint: built.fingerprint,
      requirementId: "req_abc",
      signatureSubmitted: false,
    });
  });
});
