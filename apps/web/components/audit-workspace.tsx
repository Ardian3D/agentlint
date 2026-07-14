"use client";

/**
 * Single audit page workspace: mode selector + shared form + free context / paid panel.
 * One Target URL; form values preserved across mode switches.
 * After settlement_pending, polls server payment status (never re-pays / re-signs / re-settles).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AuditModeSelector } from "./audit-mode-selector";
import { AuditForm } from "./audit-form";
import { PaymentPanel, type PaymentChallengeSummary, type PaymentUiState } from "./payment-panel";
import {
  EMPTY_AUDIT_FORM_VALUES,
  type AuditFormValues,
  type AuditMode,
} from "../lib/audit-form-values";
import {
  ApiClientError,
  createAudit,
  fetchPaymentStatus,
  type PaymentChallengeDetails,
} from "../lib/api-client";
import { validateTargetUrlClient } from "../lib/validate-url";
import {
  connectWalletOnClick,
  ensureXLayerTestnet,
  requestPaymentChallenge,
  signAndSubmitPaidAudit,
  type PaidFlowState,
} from "../lib/paid-audit-flow";
import {
  clearPaymentRestoreMeta,
  loadPaymentRestoreMeta,
  mapPaymentStatusToUi,
  nextPaymentStatusPollDelay,
  PAYMENT_STATUS_POLL_MAX_ATTEMPTS,
  savePaymentRestoreMeta,
  isTerminalPaymentStatus,
} from "../lib/payment-restoration";

const HELPERS = [
  { title: "Public only", body: "The URL must be reachable on the public internet." },
  { title: "No credentials", body: "Do not include usernames, passwords, or tokens in the URL." },
  { title: "No query or fragment", body: "Query parameters and #fragments are rejected." },
  { title: "Paths allowed", body: "Paths such as /v1/agent or /mcp are fine." },
] as const;

function toUiState(s: PaidFlowState | PaymentUiState): PaymentUiState {
  switch (s) {
    case "idle":
      return "idle";
    case "preparing":
      return "preparing_challenge";
    case "payment_required":
      return "challenge_ready";
    case "wrong_chain":
      return "wrong_network";
    case "wallet_unsupported":
      return "wallet_unsupported";
    case "awaiting_signature":
      return "awaiting_signature";
    case "preparing_authorization":
      return "preparing_authorization";
    case "rejected":
      return "user_rejected";
    case "verifying":
      return "verifying";
    case "settling":
      return "settling";
    case "settlement_pending":
      return "settlement_pending";
    case "paid":
      return "settled";
    case "audit_starting":
      return "starting_audit";
    case "expired":
      return "expired";
    case "facilitator_unavailable":
      return "facilitator_unavailable";
    case "failed_before_submission":
      return "failed_before_submission";
    case "failed_after_submission":
      return "failed_after_submission";
    case "payment_failed":
      return "failed_after_submission";
    case "locked":
      return "preparing_challenge";
    case "settled":
      return "settled";
    case "starting_audit":
      return "starting_audit";
    case "completed":
      return "completed";
    case "manual_review":
      return "manual_review";
    default:
      return "idle";
  }
}

function toChallengeSummary(
  c: PaymentChallengeDetails,
  targetDisplay?: string,
): PaymentChallengeSummary {
  const networkCaip2 =
    typeof c.accepts?.[0]?.network === "string" ? c.accepts[0].network : undefined;
  return {
    networkLabel: c.networkLabel,
    assetSymbol: c.assetSymbol,
    amountDisplay: c.amountDisplay,
    recipientSummary: c.recipientSummary,
    expiresAt: c.expiresAt,
    requirementId: c.requirementId,
    testnet: true,
    networkCaip2,
    targetDisplay,
    protectedOperation: c.resource ?? "POST /asp/v1/audit",
  };
}

function targetHostDisplay(url: string): string | undefined {
  try {
    const u = new URL(url);
    return u.host + (u.pathname === "/" ? "" : u.pathname);
  } catch {
    return undefined;
  }
}

/** Lazy initial restore from safe session metadata (no secrets). */
function readInitialRestore(): {
  mode: AuditMode;
  payState: PaidFlowState | PaymentUiState;
  payError: string | null;
  statusMessage: string | null;
  pollRequirementId: string | null;
  targetDisplay?: string;
} {
  const meta = loadPaymentRestoreMeta();
  if (!meta) {
    return {
      mode: "free",
      payState: "idle",
      payError: null,
      statusMessage: null,
      pollRequirementId: null,
    };
  }
  return {
    mode: "paid",
    payState: "settlement_pending",
    payError: "Payment is still being confirmed. Do not pay again.",
    statusMessage: "Payment is still being confirmed. Do not pay again.",
    pollRequirementId: meta.requirementId,
    targetDisplay: meta.targetDisplay,
  };
}

export function AuditWorkspace() {
  const router = useRouter();
  const initialRestore = useMemo(() => readInitialRestore(), []);
  const [mode, setMode] = useState<AuditMode>(initialRestore.mode);
  const [values, setValues] = useState<AuditFormValues>(EMPTY_AUDIT_FORM_VALUES);
  const [formError, setFormError] = useState<string | null>(null);
  const [freeBusy, setFreeBusy] = useState(false);

  const [payState, setPayState] = useState<PaidFlowState | PaymentUiState>(initialRestore.payState);
  const [challenge, setChallenge] = useState<PaymentChallengeDetails | null>(null);
  const [payError, setPayError] = useState<string | null>(initialRestore.payError);
  const [statusMessage, setStatusMessage] = useState<string | null>(initialRestore.statusMessage);
  const [idemKey, setIdemKey] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [pollRequirementId, setPollRequirementId] = useState<string | null>(
    initialRestore.pollRequirementId,
  );
  const lockedRef = useRef(false);
  const pollAttemptRef = useRef(0);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollActiveRef = useRef(false);
  const restoreStartedRef = useRef(false);

  const stopPaymentStatusPoll = useCallback(() => {
    pollActiveRef.current = false;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const navigateFromPaymentStatus = useCallback(
    (mapped: ReturnType<typeof mapPaymentStatusToUi>, publicHandle: string | null) => {
      if (!publicHandle) return;
      if (mapped.navigateTo === "report") {
        clearPaymentRestoreMeta();
        router.push(`/reports/${encodeURIComponent(publicHandle)}`);
        return;
      }
      if (mapped.navigateTo === "audit") {
        clearPaymentRestoreMeta();
        router.push(`/audits/${encodeURIComponent(publicHandle)}`);
      }
    },
    [router],
  );

  const applyPaymentStatus = useCallback(
    (status: Awaited<ReturnType<typeof fetchPaymentStatus>>) => {
      const mapped = mapPaymentStatusToUi({
        paymentStatus: status.paymentStatus,
        settlementPending: status.settlementPending,
        auditReady: status.auditReady,
        publicHandle: status.publicHandle,
        auditStatus: status.auditStatus,
      });

      setPayState(mapped.uiState);
      if (mapped.clearPendingError) {
        setPayError(null);
      }
      if (mapped.message) {
        setStatusMessage(mapped.message);
        if (mapped.uiState === "settlement_pending") {
          // Keep warning copy in pending box, not red error.
          setPayError(mapped.message);
        }
      }

      if (isTerminalPaymentStatus(status.paymentStatus) && status.paymentStatus === "settled") {
        stopPaymentStatusPoll();
        setPollRequirementId(null);
        navigateFromPaymentStatus(mapped, status.publicHandle);
        return true;
      }
      if (
        status.paymentStatus === "failed" ||
        status.paymentStatus === "expired" ||
        status.paymentStatus === "manual_review"
      ) {
        stopPaymentStatusPoll();
        setPollRequirementId(null);
        clearPaymentRestoreMeta();
        return true;
      }
      return false;
    },
    [navigateFromPaymentStatus, stopPaymentStatusPoll],
  );

  const startPaymentStatusPoll = useCallback(
    (requirementId: string, targetDisplay?: string, options?: { alreadyTracking?: boolean }) => {
      stopPaymentStatusPoll();
      pollAttemptRef.current = 0;
      pollActiveRef.current = true;
      // Avoid redundant setState when restore already initialized pollRequirementId.
      if (!options?.alreadyTracking) {
        setPollRequirementId(requirementId);
      }
      savePaymentRestoreMeta({ requirementId, targetDisplay });

      const tick = async () => {
        if (!pollActiveRef.current) return;
        try {
          const status = await fetchPaymentStatus(requirementId);
          // Polling must never call settle, create challenge, or request signature.
          const terminal = applyPaymentStatus(status);
          if (terminal || !pollActiveRef.current) return;
        } catch {
          // Network blip — keep polling until bound.
        }

        pollAttemptRef.current += 1;
        if (pollAttemptRef.current >= PAYMENT_STATUS_POLL_MAX_ATTEMPTS) {
          pollActiveRef.current = false;
          setPayError("Payment confirmation is taking longer than expected. Do not pay again.");
          return;
        }
        if (!pollActiveRef.current) return;
        const delay = nextPaymentStatusPollDelay(pollAttemptRef.current);
        pollTimerRef.current = setTimeout(() => {
          void tick();
        }, delay);
      };

      // Immediate first poll so refresh/restoration is snappy.
      void tick();
    },
    [applyPaymentStatus, stopPaymentStatusPoll],
  );

  // On mount: if safe session restore metadata exists, poll server status.
  // UI mode/state already initialized from sessionStorage. All setState runs only
  // after await (async callback) — never synchronously in this effect body.
  useEffect(() => {
    const requirementId = initialRestore.pollRequirementId;
    if (!requirementId) return;

    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    pollActiveRef.current = true;
    restoreStartedRef.current = true;
    savePaymentRestoreMeta({
      requirementId,
      targetDisplay: initialRestore.targetDisplay,
    });

    const schedule = (delayMs: number) => {
      timer = setTimeout(() => {
        void tick();
      }, delayMs);
    };

    const tick = async () => {
      if (cancelled || !pollActiveRef.current) return;
      try {
        const status = await fetchPaymentStatus(requirementId);
        if (cancelled || !pollActiveRef.current) return;
        // setState only after await (external system response).
        const terminal = applyPaymentStatus(status);
        if (terminal) {
          pollActiveRef.current = false;
          return;
        }
      } catch {
        // Network blip — keep polling until bound.
      }
      if (cancelled || !pollActiveRef.current) return;
      attempt += 1;
      if (attempt >= PAYMENT_STATUS_POLL_MAX_ATTEMPTS) {
        pollActiveRef.current = false;
        setPayError("Payment confirmation is taking longer than expected. Do not pay again.");
        return;
      }
      schedule(nextPaymentStatusPollDelay(attempt));
    };

    // First poll asynchronously so the effect body stays free of setState.
    schedule(0);

    return () => {
      cancelled = true;
      pollActiveRef.current = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore poll once on mount
  }, []);

  // Stop in-session poll on unmount (covers non-restore polling paths).
  useEffect(() => {
    return () => {
      stopPaymentStatusPoll();
    };
  }, [stopPaymentStatusPoll]);

  const onChange = useCallback((next: Partial<AuditFormValues>) => {
    setValues((prev) => ({ ...prev, ...next }));
  }, []);

  const formReady = useMemo(() => {
    if (!values.consent) return false;
    const v = validateTargetUrlClient(values.targetUrl);
    return v.ok;
  }, [values.consent, values.targetUrl]);

  const stableIdem = useCallback(() => {
    if (idemKey) return idemKey;
    const k =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `paid-${Date.now()}`;
    setIdemKey(k);
    return k;
  }, [idemKey]);

  const buildBody = useCallback(() => {
    const validation = validateTargetUrlClient(values.targetUrl);
    if (!validation.ok) {
      return { ok: false as const, message: validation.message };
    }
    if (!values.consent) {
      return {
        ok: false as const,
        message: "Confirm that the target is public and you are authorized to audit it.",
      };
    }
    return {
      ok: true as const,
      body: {
        targetUrl: validation.normalized,
        serviceName: values.serviceName.trim() || undefined,
        serviceDescription: values.serviceDescription.trim() || undefined,
        reportVisibility: "unlisted" as const,
      },
      normalized: validation.normalized,
    };
  }, [values]);

  const onFreeSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      setFormError(null);
      const built = buildBody();
      if (!built.ok) {
        setFormError(built.message);
        return;
      }
      setFreeBusy(true);
      try {
        const idempotencyKey =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `web-${Date.now()}`;
        const result = await createAudit(built.body, { idempotencyKey });
        router.push(`/audits/${encodeURIComponent(result.data.publicHandle)}`);
      } catch (err) {
        if (err instanceof ApiClientError) {
          if (err.status === 429) {
            setFormError(err.message || "Too many requests. Please try again later.");
            return;
          }
          if (
            err.status === 403 ||
            err.code === "TARGET_PRIVATE_NETWORK" ||
            err.code === "TARGET_BLOCKED"
          ) {
            setFormError(
              err.message || "Target cannot be audited under public-target safety policy.",
            );
            return;
          }
          if (err.status >= 400 && err.status < 500) {
            setFormError(err.message);
            return;
          }
          setFormError("Something went wrong while starting the audit. Please try again.");
          return;
        }
        setFormError("Network error. Check your connection and try again.");
      } finally {
        setFreeBusy(false);
      }
    },
    [buildBody, router],
  );

  const onRequestChallenge = useCallback(async () => {
    if (lockedRef.current || pollRequirementId) return;
    setPayError(null);
    setStatusMessage(null);
    setFormError(null);
    const built = buildBody();
    if (!built.ok) {
      setPayError(built.message);
      return;
    }
    lockedRef.current = true;
    setPayBusy(true);
    setPayState("preparing");
    try {
      const result = await requestPaymentChallenge(built.body, stableIdem());
      if (result.kind === "challenge") {
        setChallenge(result.challenge);
        setPayState("payment_required");
        return;
      }
      if (result.kind === "accepted") {
        setPayState("paid");
        clearPaymentRestoreMeta();
        router.push(`/audits/${encodeURIComponent(result.response.data.publicHandle)}`);
        return;
      }
      if (result.kind === "settlement_pending") {
        setPayState("settlement_pending");
        setPayError(result.message);
        setStatusMessage(result.message);
        const rid = result.requirementId ?? challenge?.requirementId;
        if (rid) {
          startPaymentStatusPoll(rid, targetHostDisplay(built.normalized));
        }
        return;
      }
      setPayState(result.state);
      setPayError(result.message);
    } finally {
      lockedRef.current = false;
      setPayBusy(false);
    }
  }, [buildBody, stableIdem, router, challenge, startPaymentStatusPoll, pollRequirementId]);

  const onConnectAndPay = useCallback(async () => {
    if (lockedRef.current || !challenge || pollRequirementId) return;
    lockedRef.current = true;
    setPayBusy(true);
    setPayError(null);
    setStatusMessage(null);
    try {
      setPayState("preparing");
      let provider;
      let address: `0x${string}`;
      try {
        const connected = await connectWalletOnClick();
        provider = connected.provider;
        address = connected.address;
      } catch {
        setPayState("wallet_unsupported");
        setPayError("No compatible browser wallet was detected.");
        return;
      }

      try {
        await ensureXLayerTestnet(provider);
      } catch {
        setPayState("wrong_chain");
        setPayError("Switch to X Layer testnet (chain 1952) to continue.");
        return;
      }

      setPayState("awaiting_signature");
      const built = buildBody();
      if (!built.ok) {
        setPayError(built.message);
        setPayState("payment_required");
        return;
      }

      // Signature + PAYMENT-SIGNATURE encode (browser-safe base64url) then verify/settle.
      setPayState("preparing_authorization");
      const result = await signAndSubmitPaidAudit({
        body: built.body,
        idempotencyKey: stableIdem(),
        challenge,
        provider,
        address,
      });

      if (result.kind === "accepted") {
        setPayState("audit_starting");
        clearPaymentRestoreMeta();
        router.push(`/audits/${encodeURIComponent(result.response.data.publicHandle)}`);
        return;
      }
      if (result.kind === "settlement_pending") {
        setPayState("settlement_pending");
        setPayError(result.message);
        setStatusMessage(result.message);
        const rid = result.requirementId ?? challenge.requirementId;
        if (rid) {
          startPaymentStatusPoll(rid, targetHostDisplay(built.normalized));
        }
        return;
      }
      if (result.kind === "challenge") {
        setChallenge(result.challenge);
        setPayState("payment_required");
        return;
      }
      setPayState(result.state);
      setPayError(result.message);
    } finally {
      lockedRef.current = false;
      setPayBusy(false);
    }
  }, [challenge, buildBody, stableIdem, router, startPaymentStatusPoll, pollRequirementId]);

  const onSwitchNetwork = useCallback(async () => {
    try {
      const { provider } = await connectWalletOnClick();
      await ensureXLayerTestnet(provider);
      setPayState(challenge ? "payment_required" : "idle");
      setPayError(null);
    } catch {
      setPayState("wrong_chain");
      setPayError("Could not switch to X Layer testnet.");
    }
  }, [challenge]);

  const onRetryChallenge = useCallback(() => {
    if (pollRequirementId) return; // Never create a new challenge while restoring.
    stopPaymentStatusPoll();
    clearPaymentRestoreMeta();
    setIdemKey(null);
    setChallenge(null);
    setPayState("idle");
    setPayError(null);
    setStatusMessage(null);
  }, [pollRequirementId, stopPaymentStatusPoll]);

  const busy = freeBusy || payBusy || Boolean(pollRequirementId);
  const targetDisplay = challenge
    ? (targetHostDisplay(values.targetUrl) ?? values.targetUrl)
    : undefined;

  return (
    <div className="space-y-6" data-testid="audit-workspace">
      <AuditModeSelector mode={mode} onModeChange={setMode} disabled={busy} />

      <div
        id="audit-mode-panel"
        role="tabpanel"
        aria-labelledby={mode === "free" ? "audit-mode-free" : "audit-mode-paid"}
        className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.95fr)] lg:gap-10"
      >
        <div className="min-w-0 space-y-4">
          <AuditForm
            values={values}
            onChange={onChange}
            mode={mode}
            onFreeSubmit={onFreeSubmit}
            busy={busy}
            error={mode === "free" ? formError : null}
            showFreeCta={mode === "free"}
          />
        </div>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-24">
          {mode === "free" ? (
            <>
              <div
                className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface)] p-5 shadow-[var(--al-shadow-xs)] sm:p-6"
                data-testid="free-context-panel"
              >
                <h2 className="text-sm font-semibold tracking-tight text-[var(--al-color-charcoal)]">
                  Target requirements
                </h2>
                <p className="mt-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                  Only public path-only URLs are accepted. Private networks, credentials, query
                  strings, and fragments are rejected before any sampling begins.
                </p>
                <ul className="mt-5 space-y-3">
                  {HELPERS.map((item) => (
                    <li key={item.title} className="flex gap-3">
                      <span
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--al-color-lime)]"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-semibold text-[var(--al-color-charcoal)]">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-xs leading-5 text-[var(--al-color-charcoal-muted)]">
                          {item.body}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-[var(--al-radius-xl)] border border-[var(--al-color-border)] bg-[var(--al-color-surface-muted)] p-5 sm:p-6">
                <h2 className="text-sm font-semibold tracking-tight text-[var(--al-color-charcoal)]">
                  What you get
                </h2>
                <ul className="mt-3 space-y-2 text-sm leading-6 text-[var(--al-color-charcoal-muted)]">
                  <li>Deterministic readiness score and grade</li>
                  <li>Category breakdown and evidence-backed findings</li>
                  <li>Honest limitations and optional AI advisory</li>
                  <li>Unlisted share link with an opaque handle</li>
                </ul>
              </div>
            </>
          ) : (
            <PaymentPanel
              state={toUiState(payState)}
              challenge={challenge ? toChallengeSummary(challenge, targetDisplay) : null}
              error={payError}
              statusMessage={statusMessage}
              formReady={formReady}
              busy={payBusy || Boolean(pollRequirementId)}
              onRequestChallenge={() => void onRequestChallenge()}
              onConnectAndPay={() => void onConnectAndPay()}
              onSwitchNetwork={() => void onSwitchNetwork()}
              onRetryChallenge={onRetryChallenge}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
