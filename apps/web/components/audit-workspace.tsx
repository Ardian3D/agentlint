"use client";

/**
 * Single audit page workspace: mode selector + shared form + free context / paid panel.
 * Mode source of truth: URL ?mode=free|paid (SSR-visible).
 * Payment restore: post-hydration only (sessionStorage never drives first render).
 * Wallet: wagmi + RainbowKit; authorization: official ExactEvmScheme buyer.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useAccount, useSwitchChain, useWalletClient } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { AuditModeSelector } from "./audit-mode-selector";
import { AuditForm } from "./audit-form";
import {
  PaymentPanel,
  type PaymentChallengeSummary,
  type PaymentUiState,
  type PaidCtaKind,
} from "./payment-panel";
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
  requestPaymentChallenge,
  resolvePaidPrimaryAction,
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
  shouldHidePaymentCta,
} from "../lib/payment-restoration";
import {
  buildCanonicalPaidBody,
  createPaymentSession,
  generatePaymentIdempotencyKey,
  isPaymentFormLocked,
  isSessionObsolete,
  resolvePaymentSessionAction,
  SESSION_LOCKED_MESSAGE,
  SESSION_OBSOLETE_MESSAGE,
  type PaymentSession,
} from "../lib/payment-session";
import { resolveNavigationTarget } from "../lib/safe-product-url";
import { createWalletClientBuyerSigner } from "../lib/wallet-signer";
import { XLAYER_TESTNET_CHAIN_ID, isXLayerTestnet } from "../lib/xlayer-chain";
import { SAFE_PAYMENT_DISPLAY, payButtonLabelFromChallenge } from "../lib/safe-payment-display";
import { auditModeQuery } from "../lib/audit-mode";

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
    protectedOperation: c.resource ?? "Paid audit",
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

/** Client-only true after hydration; server + first paint are false (SSR-safe). */
function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function AuditWorkspace({ initialMode = "free" }: { initialMode?: AuditMode }) {
  const router = useRouter();
  const hydrated = useHydrated();
  // SSR + first client paint: mode from URL only (never sessionStorage on first render).
  const [mode, setMode] = useState<AuditMode>(initialMode);
  const [prevInitialMode, setPrevInitialMode] = useState(initialMode);
  // Adjust local mode when URL-derived prop changes (React-recommended render-time sync).
  if (initialMode !== prevInitialMode) {
    setPrevInitialMode(initialMode);
    setMode(initialMode);
  }
  const [values, setValues] = useState<AuditFormValues>(EMPTY_AUDIT_FORM_VALUES);
  const [formError, setFormError] = useState<string | null>(null);
  const [freeBusy, setFreeBusy] = useState(false);

  const [payState, setPayState] = useState<PaidFlowState | PaymentUiState>("idle");
  const [challenge, setChallenge] = useState<PaymentChallengeDetails | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [payErrorCode, setPayErrorCode] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  /** Bound payment session (key + immutable body). Null until first Pay of a session. */
  const [paymentSession, setPaymentSession] = useState<PaymentSession | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [pollRequirementId, setPollRequirementId] = useState<string | null>(null);
  /** Server-built settled proof (explorer link); never client-authored. */
  const [paymentProof, setPaymentProof] = useState<
    import("../lib/api-client").PublicPaymentProofResponse | null
  >(null);
  /** Server-provided relative product paths (never client-constructed handles). */
  const [statusHref, setStatusHref] = useState<string | null>(null);
  const [reportHref, setReportHref] = useState<string | null>(null);
  /** Render-safe flag: navigation already started (refs must not be read during render). */
  const [hasNavigated, setHasNavigated] = useState(false);

  const lockedRef = useRef(false);
  const pollAttemptRef = useRef(0);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollActiveRef = useRef(false);
  const signingStartedRef = useRef(false);
  /** Navigate at most once per settled operation (async guard; mirror hasNavigated for render). */
  const navigatedRef = useRef(false);
  /** Bounded single recovery GET after unexpected status-page 404. */
  const recoveryAttemptedRef = useRef(false);
  /** Latest session for async handlers (avoid stale closure on key/body). */
  const paymentSessionRef = useRef<PaymentSession | null>(null);

  useEffect(() => {
    paymentSessionRef.current = paymentSession;
  }, [paymentSession]);

  const { address, isConnected, chainId, status: accountStatus } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { switchChainAsync } = useSwitchChain();
  const { openConnectModal } = useConnectModal();

  const stopPaymentStatusPoll = useCallback(() => {
    pollActiveRef.current = false;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const navigateFromPaymentStatus = useCallback(
    (
      mapped: ReturnType<typeof mapPaymentStatusToUi>,
      status: Awaited<ReturnType<typeof fetchPaymentStatus>>,
    ) => {
      if (navigatedRef.current) return;
      const target = resolveNavigationTarget({
        navigateTo: mapped.navigateTo,
        statusUrl: status.statusUrl,
        reportUrl: status.reportUrl,
        publicHandle: status.publicHandle,
      });
      if (!target) return;
      navigatedRef.current = true;
      setHasNavigated(true);
      stopPaymentStatusPoll();
      setPollRequirementId(null);
      // Keep restore meta until navigation completes successfully; clear on leave.
      clearPaymentRestoreMeta();
      // Client-side navigation — no full reload, no new payment.
      router.replace(target);
    },
    [router, stopPaymentStatusPoll],
  );

  const applyPaymentStatus = useCallback(
    (status: Awaited<ReturnType<typeof fetchPaymentStatus>>) => {
      const mapped = mapPaymentStatusToUi({
        paymentStatus: status.paymentStatus,
        settlementPending: status.settlementPending,
        auditReady: status.auditReady,
        publicHandle: status.publicHandle,
        auditStatus: status.auditStatus,
        auditProductStatus: status.auditProductStatus ?? status.auditStatus,
        reportUrl: status.reportUrl,
      });

      setPayState(mapped.uiState);
      if (status.paymentProof) {
        setPaymentProof(status.paymentProof);
      }
      const nextStatus = resolveNavigationTarget({
        navigateTo: "audit",
        statusUrl: status.statusUrl,
        publicHandle: status.publicHandle,
      });
      const nextReport = resolveNavigationTarget({
        navigateTo: "report",
        reportUrl: status.reportUrl,
        publicHandle: status.reportUrl ? status.publicHandle : null,
      });
      if (nextStatus) setStatusHref(nextStatus);
      if (nextReport) setReportHref(nextReport);
      if (mapped.clearPendingError) {
        setPayError(null);
      }
      if (mapped.message) {
        setStatusMessage(mapped.message);
        if (mapped.uiState === "settlement_pending") {
          setPayError(mapped.message);
        }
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

      if (status.paymentStatus === "settled") {
        if (mapped.navigateTo) {
          navigateFromPaymentStatus(mapped, status);
          return true;
        }
        // Settled but audit not ready — keep bounded polling; never Pay again.
        return !mapped.keepPolling;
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
      if (!options?.alreadyTracking) {
        setPollRequirementId(requirementId);
      }
      savePaymentRestoreMeta({ requirementId, targetDisplay });

      const tick = async () => {
        if (!pollActiveRef.current) return;
        try {
          const status = await fetchPaymentStatus(requirementId);
          const terminal = applyPaymentStatus(status);
          if (terminal || !pollActiveRef.current) return;
        } catch {
          // Network blip — keep polling until bound.
        }

        pollAttemptRef.current += 1;
        if (pollAttemptRef.current >= PAYMENT_STATUS_POLL_MAX_ATTEMPTS) {
          pollActiveRef.current = false;
          setPayState((prev) =>
            prev === "settlement_pending" || prev === "settled" || prev === "starting_audit"
              ? "settled"
              : prev,
          );
          setStatusMessage(
            "Your payment is confirmed, but the audit is taking longer to prepare. You will not be charged again. Keep this page open or return using this payment session.",
          );
          setPayError(
            "Your payment is confirmed, but the audit is taking longer to prepare. You will not be charged again.",
          );
          return;
        }
        if (!pollActiveRef.current) return;
        const delay = nextPaymentStatusPollDelay(pollAttemptRef.current);
        pollTimerRef.current = setTimeout(() => {
          void tick();
        }, delay);
      };

      void tick();
    },
    [applyPaymentStatus, stopPaymentStatusPoll],
  );

  // After hydration: restore payment poll from sessionStorage (never drives first paint mode).
  useEffect(() => {
    if (!hydrated) return;

    const meta = loadPaymentRestoreMeta();
    if (!meta) return;

    const requirementId = meta.requirementId;
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    pollActiveRef.current = true;

    // Align URL after mount only (first paint already used URL initialMode).
    if (initialMode !== "paid") {
      router.replace(`/audit?${auditModeQuery("paid")}`, { scroll: false });
    }

    savePaymentRestoreMeta({
      requirementId,
      targetDisplay: meta.targetDisplay,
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
        // keep polling
      }
      if (cancelled || !pollActiveRef.current) return;
      attempt += 1;
      if (attempt >= PAYMENT_STATUS_POLL_MAX_ATTEMPTS) {
        pollActiveRef.current = false;
        setPayState("settled");
        setStatusMessage(
          "Your payment is confirmed, but the audit is taking longer to prepare. You will not be charged again. Keep this page open or return using this payment session.",
        );
        setPayError(
          "Your payment is confirmed, but the audit is taking longer to prepare. You will not be charged again.",
        );
        return;
      }
      schedule(nextPaymentStatusPollDelay(attempt));
    };

    // Deferred so effect body has no synchronous setState (lint + cascading renders).
    schedule(0);
    // Optimistic pending UI only after first microtask of restore path.
    const pendingUi = setTimeout(() => {
      if (cancelled) return;
      setPollRequirementId(requirementId);
      setPayState("settlement_pending");
      setPayError("Payment is still being confirmed. Do not pay again.");
      setStatusMessage("Payment is still being confirmed. Do not pay again.");
      if (initialMode !== "paid") {
        setMode("paid");
      }
    }, 0);

    return () => {
      cancelled = true;
      pollActiveRef.current = false;
      if (timer) clearTimeout(timer);
      clearTimeout(pendingUi);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once after hydration
  }, [hydrated]);

  useEffect(() => {
    return () => {
      stopPaymentStatusPoll();
    };
  }, [stopPaymentStatusPoll]);

  const formLocked = isPaymentFormLocked({
    signatureSubmitted: Boolean(paymentSession?.signatureSubmitted),
    pollActive: Boolean(pollRequirementId),
    payState: String(payState),
  });

  const sessionObsolete = isSessionObsolete(paymentSession, values);

  const onModeChange = useCallback(
    (next: AuditMode) => {
      if (payBusy || Boolean(pollRequirementId) || formLocked) return;
      // Switching mode away from paid with an unsubmitted challenge invalidates the session.
      if (
        mode === "paid" &&
        next === "free" &&
        paymentSession &&
        !paymentSession.signatureSubmitted
      ) {
        setPaymentSession(null);
        paymentSessionRef.current = null;
        setChallenge(null);
        setPayState("idle");
        setPayError(null);
        setPayErrorCode(null);
        setStatusMessage(null);
      }
      setMode(next);
      router.replace(`/audit?${auditModeQuery(next)}`, { scroll: false });
    },
    [payBusy, pollRequirementId, formLocked, mode, paymentSession, router],
  );

  const onChange = useCallback(
    (next: Partial<AuditFormValues>) => {
      if (formLocked) return;
      setValues((prev) => {
        const merged = { ...prev, ...next };
        // After a challenge exists (unsubmitted), form drift marks session obsolete.
        const sess = paymentSessionRef.current;
        if (sess && !sess.signatureSubmitted && isSessionObsolete(sess, merged)) {
          // Defer status UI update (cannot setState other components sync during render of parent setState).
          queueMicrotask(() => {
            if (paymentSessionRef.current !== sess) return;
            setPayState("idle");
            setChallenge(null);
            setPayError(SESSION_OBSOLETE_MESSAGE);
            setPayErrorCode("PAYMENT_SESSION_OBSOLETE");
            setStatusMessage(SESSION_OBSOLETE_MESSAGE);
            // Keep session object so reset can clear key explicitly; mark obsolete via fingerprint mismatch.
          });
        }
        return merged;
      });
    },
    [formLocked],
  );

  const formReady = useMemo(() => {
    if (!values.consent) return false;
    const v = validateTargetUrlClient(values.targetUrl);
    return v.ok;
  }, [values.consent, values.targetUrl]);

  /**
   * Safe session reset: clear key/challenge/snapshot only.
   * Does not open wallet, request challenge, or submit payment.
   * Preserves current form values. New key only on next explicit Pay.
   */
  const onResetPaymentSession = useCallback(() => {
    if (pollRequirementId) return;
    if (paymentSession?.signatureSubmitted) return;
    if (formLocked) return;
    stopPaymentStatusPoll();
    clearPaymentRestoreMeta();
    setPaymentSession(null);
    paymentSessionRef.current = null;
    setChallenge(null);
    setPayState("idle");
    setPayError(null);
    setPayErrorCode(null);
    setStatusMessage(null);
    setPaymentProof(null);
    setStatusHref(null);
    setReportHref(null);
    navigatedRef.current = false;
    setHasNavigated(false);
    signingStartedRef.current = false;
    lockedRef.current = false;
  }, [pollRequirementId, paymentSession?.signatureSubmitted, formLocked, stopPaymentStatusPoll]);

  const onFreeSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      setFormError(null);
      const built = buildCanonicalPaidBody(values);
      if (!built.ok) {
        setFormError(built.message);
        return;
      }
      setFreeBusy(true);
      try {
        const idempotencyKey = generatePaymentIdempotencyKey();
        const result = await createAudit(built.body, { idempotencyKey });
        const target =
          resolveNavigationTarget({
            navigateTo: "audit",
            statusUrl: result.data.statusUrl,
            reportUrl: result.data.reportUrl,
            publicHandle: result.data.publicHandle,
          }) ?? `/audits/${result.data.publicHandle}`;
        router.replace(target);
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
    [values, router],
  );

  /**
   * Single-action paid primary:
   * Connect → Switch network → Pay (internal challenge → sign → verify → settle → audit).
   * One Idempotency-Key + immutable body per session; never reuse after form drift.
   */
  const onPrimaryPaidAction = useCallback(async () => {
    if (lockedRef.current || pollRequirementId) return;
    if (formLocked) return;

    // Disconnected: open wallet modal only on explicit click.
    if (!isConnected || !address) {
      openConnectModal?.();
      return;
    }

    // Wrong network: switch via wagmi (user-initiated).
    if (!isXLayerTestnet(chainId)) {
      setPayBusy(true);
      setPayError(null);
      setPayErrorCode(null);
      try {
        await switchChainAsync({ chainId: XLAYER_TESTNET_CHAIN_ID });
        setPayState("idle");
      } catch {
        setPayState("wrong_chain");
        setPayError("Could not switch to X Layer testnet.");
      } finally {
        setPayBusy(false);
      }
      return;
    }

    // If form diverged after a prior challenge, require explicit session reset first.
    if (
      sessionObsolete ||
      payErrorCode === "IDEMPOTENCY_CONFLICT" ||
      payErrorCode === "PAYMENT_SESSION_OBSOLETE"
    ) {
      setPayError(SESSION_OBSOLETE_MESSAGE);
      setPayErrorCode("PAYMENT_SESSION_OBSOLETE");
      setStatusMessage(SESSION_OBSOLETE_MESSAGE);
      return;
    }

    // Pay path: validate → bind session (key+body) → challenge → authorize → submit.
    if (!formReady) {
      setPayError("Enter a valid public target URL and confirm consent to enable payment.");
      return;
    }

    const built = buildCanonicalPaidBody(values);
    if (!built.ok) {
      setPayError(built.message);
      return;
    }

    if (!walletClient) {
      setPayState("wallet_unsupported");
      setPayError("Wallet is not ready. Try connecting again.");
      return;
    }

    // Create or reuse session only when body still matches.
    let session = paymentSessionRef.current;
    if (!session || session.bodyFingerprint !== built.fingerprint || session.signatureSubmitted) {
      // New operation: fresh key bound to this exact body. Never reuse prior key.
      const key = generatePaymentIdempotencyKey();
      session = createPaymentSession({
        idempotencyKey: key,
        body: built.body,
      });
      setPaymentSession(session);
      paymentSessionRef.current = session;
    }

    const boundBody = session.canonicalBody;
    const idempotencyKey = session.idempotencyKey;

    lockedRef.current = true;
    setPayBusy(true);
    setPayError(null);
    setPayErrorCode(null);
    setStatusMessage(null);
    signingStartedRef.current = false;

    try {
      // 1) Fresh challenge only on Pay click (not while filling the form).
      setPayState("preparing");
      const challengeResult = await requestPaymentChallenge(boundBody, idempotencyKey);

      if (challengeResult.kind === "accepted") {
        setPayState("audit_starting");
        setPaymentSession((prev) => (prev ? { ...prev, signatureSubmitted: true } : prev));
        const data = challengeResult.response.data;
        const target =
          resolveNavigationTarget({
            navigateTo: "audit",
            statusUrl: data.statusUrl,
            reportUrl: data.reportUrl,
            publicHandle: data.publicHandle,
          }) ?? (data.publicHandle ? `/audits/${data.publicHandle}` : null);
        if (target && !navigatedRef.current) {
          navigatedRef.current = true;
          setHasNavigated(true);
          clearPaymentRestoreMeta();
          router.replace(target);
        }
        return;
      }
      if (challengeResult.kind === "settlement_pending") {
        setPayState("settlement_pending");
        setPayError(challengeResult.message);
        setStatusMessage(challengeResult.message);
        setPaymentSession((prev) =>
          prev
            ? {
                ...prev,
                signatureSubmitted: true,
                requirementId: challengeResult.requirementId ?? prev.requirementId,
              }
            : prev,
        );
        const rid = challengeResult.requirementId;
        if (rid) {
          startPaymentStatusPoll(rid, targetHostDisplay(built.normalizedTarget));
        }
        return;
      }
      if (challengeResult.kind === "error") {
        setPayState(challengeResult.state);
        setPayErrorCode(challengeResult.code ?? null);
        setPayError(
          challengeResult.code === "IDEMPOTENCY_CONFLICT"
            ? SESSION_OBSOLETE_MESSAGE
            : challengeResult.state === "expired"
              ? "Payment session expired. Start a new payment session when ready."
              : challengeResult.message,
        );
        if (challengeResult.code === "IDEMPOTENCY_CONFLICT") {
          setStatusMessage(SESSION_OBSOLETE_MESSAGE);
        }
        return;
      }

      const freshChallenge = challengeResult.challenge;
      setChallenge(freshChallenge);
      setPaymentSession((prev) =>
        prev ? { ...prev, requirementId: freshChallenge.requirementId } : prev,
      );
      setPayState("payment_required");

      // 2) Build official ExactEvmScheme authorization via wagmi wallet client.
      if (signingStartedRef.current) return;
      signingStartedRef.current = true;

      setPayState("awaiting_signature");
      setPayState("preparing_authorization");

      // Mark signature path started so form locks even if wallet is slow.
      setPaymentSession((prev) => (prev ? { ...prev, signatureSubmitted: true } : prev));

      const signer = createWalletClientBuyerSigner(walletClient, address as `0x${string}`);
      // Always submit the immutable session body — never rebuild from live form state.
      const result = await signAndSubmitPaidAudit({
        body: boundBody,
        idempotencyKey,
        challenge: freshChallenge,
        signer,
      });

      if (result.kind === "accepted") {
        setPayState("audit_starting");
        const data = result.response.data;
        const target =
          resolveNavigationTarget({
            navigateTo: "audit",
            statusUrl: data.statusUrl,
            reportUrl: data.reportUrl,
            publicHandle: data.publicHandle,
          }) ?? (data.publicHandle ? `/audits/${data.publicHandle}` : null);
        if (target && !navigatedRef.current) {
          navigatedRef.current = true;
          setHasNavigated(true);
          clearPaymentRestoreMeta();
          router.replace(target);
        }
        return;
      }
      if (result.kind === "settlement_pending") {
        setPayState("settlement_pending");
        setPayError(result.message);
        setStatusMessage(result.message);
        const rid = result.requirementId ?? freshChallenge.requirementId;
        setPaymentSession((prev) =>
          prev
            ? { ...prev, signatureSubmitted: true, requirementId: rid ?? prev.requirementId }
            : prev,
        );
        if (rid) {
          startPaymentStatusPoll(rid, targetHostDisplay(built.normalizedTarget));
        }
        return;
      }
      if (result.kind === "challenge") {
        // Do not silently re-challenge after signature path; present as session issue.
        setChallenge(result.challenge);
        setPayState("expired");
        setPayError("Payment session expired. Start a new payment session when ready.");
        // Signature may not have been accepted — allow reset if server says expired.
        setPaymentSession((prev) => (prev ? { ...prev, signatureSubmitted: false } : prev));
        return;
      }
      if (result.kind === "error") {
        setPayState(result.state);
        setPayErrorCode(result.code ?? null);
        // User rejected / pre-submit failure: allow session reset (no payment submitted).
        if (
          result.state === "rejected" ||
          result.state === "failed_before_submission" ||
          result.state === "expired"
        ) {
          setPaymentSession((prev) => (prev ? { ...prev, signatureSubmitted: false } : prev));
        }
        setPayError(
          result.code === "IDEMPOTENCY_CONFLICT"
            ? SESSION_OBSOLETE_MESSAGE
            : result.state === "expired"
              ? "Payment session expired. Start a new payment session when ready."
              : result.message,
        );
        if (result.code === "IDEMPOTENCY_CONFLICT") {
          setStatusMessage(SESSION_OBSOLETE_MESSAGE);
        }
        return;
      }
    } finally {
      lockedRef.current = false;
      setPayBusy(false);
      signingStartedRef.current = false;
    }
  }, [
    pollRequirementId,
    formLocked,
    isConnected,
    address,
    chainId,
    openConnectModal,
    switchChainAsync,
    sessionObsolete,
    payErrorCode,
    formReady,
    values,
    walletClient,
    router,
    startPaymentStatusPoll,
  ]);

  const onRetryStatusCheck = useCallback(() => {
    const meta = loadPaymentRestoreMeta();
    const rid = pollRequirementId ?? meta?.requirementId;
    if (!rid) return;
    recoveryAttemptedRef.current = false;
    navigatedRef.current = false;
    setHasNavigated(false);
    setPayError(null);
    setPayErrorCode(null);
    setStatusMessage("Checking payment status…");
    startPaymentStatusPoll(rid, meta?.targetDisplay, {
      alreadyTracking: Boolean(pollRequirementId),
    });
  }, [pollRequirementId, startPaymentStatusPoll]);

  const busy = freeBusy || payBusy || Boolean(pollRequirementId);
  const targetDisplay =
    targetHostDisplay(values.targetUrl) ?? (values.targetUrl.trim() || undefined);

  const amountLabel = payButtonLabelFromChallenge(
    challenge?.amountDisplay ?? SAFE_PAYMENT_DISPLAY.amountDisplay,
  );

  const sessionAction = resolvePaymentSessionAction({
    payState: String(payState),
    pollActive: Boolean(pollRequirementId),
    sessionObsolete,
    errorCode: payErrorCode,
    errorMessage: payError,
  });

  // Use render-safe state only (never refs during render — react-hooks/refs).
  const hidePaymentCta =
    shouldHidePaymentCta(String(payState), Boolean(pollRequirementId)) ||
    hasNavigated ||
    sessionObsolete ||
    sessionAction.kind === "reset_session" ||
    formLocked;

  const primary = resolvePaidPrimaryAction({
    formReady,
    isConnected: Boolean(isConnected && address && accountStatus === "connected"),
    chainId,
    busy: payBusy,
    pollActive: Boolean(pollRequirementId),
    amountLabel,
    // payBusy covers in-flight lock; ref is only for re-entrancy inside handlers.
    flowLocked: payBusy || formLocked,
    hidePaymentCta,
  });

  const panelStatusMessage =
    statusMessage ??
    (sessionObsolete
      ? SESSION_OBSOLETE_MESSAGE
      : formLocked && !pollRequirementId
        ? SESSION_LOCKED_MESSAGE
        : null);

  const showResetSession = sessionAction.kind === "reset_session";
  const resetSessionLabel =
    sessionAction.kind === "reset_session" ? sessionAction.label : "Start a new payment session";

  // Until hydrated, treat paid primary as connect shell so SSR/client HTML match
  // (wallet connection state is not known on server).
  const primaryKind: PaidCtaKind = !hydrated
    ? "connect"
    : primary.kind === "connect"
      ? "connect"
      : primary.kind === "switch"
        ? "switch"
        : primary.kind === "busy"
          ? "busy"
          : primary.kind === "pay"
            ? "pay"
            : "hidden";

  const primaryLabel = !hydrated
    ? "Connect wallet"
    : primary.kind === "busy"
      ? primary.label
      : primary.kind === "hidden"
        ? ""
        : primary.label;

  const primaryEnabled = !hydrated
    ? false
    : primary.kind === "busy" || primary.kind === "hidden"
      ? false
      : primary.enabled;

  return (
    <div
      className="space-y-6"
      data-testid="audit-workspace"
      data-hydrated={hydrated ? "true" : "false"}
    >
      <AuditModeSelector mode={mode} onModeChange={onModeChange} disabled={busy} />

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
            busy={busy || formLocked}
            error={mode === "free" ? formError : null}
            showFreeCta={mode === "free"}
          />
          {mode === "paid" && formLocked ? (
            <p
              className="text-xs leading-5 text-[var(--al-color-charcoal-muted)]"
              data-testid="payment-form-locked-hint"
            >
              {SESSION_LOCKED_MESSAGE}
            </p>
          ) : null}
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
              challenge={
                challenge && !sessionObsolete ? toChallengeSummary(challenge, targetDisplay) : null
              }
              preview={{
                targetDisplay,
                amountDisplay: SAFE_PAYMENT_DISPLAY.amountDisplay,
                assetSymbol: SAFE_PAYMENT_DISPLAY.assetSymbol,
                networkLabel: SAFE_PAYMENT_DISPLAY.networkLabel,
              }}
              error={
                payError ??
                (sessionObsolete
                  ? SESSION_OBSOLETE_MESSAGE
                  : sessionAction.kind === "reset_session"
                    ? sessionAction.message
                    : null)
              }
              statusMessage={panelStatusMessage}
              formReady={formReady}
              busy={payBusy || Boolean(pollRequirementId)}
              primaryKind={primaryKind}
              primaryLabel={primaryLabel}
              primaryEnabled={primaryEnabled}
              onPrimaryAction={() => void onPrimaryPaidAction()}
              showResetSession={showResetSession}
              resetSessionLabel={resetSessionLabel}
              onResetSession={onResetPaymentSession}
              onRetryStatusCheck={onRetryStatusCheck}
              paymentProof={paymentProof}
              statusHref={statusHref}
              reportHref={reportHref}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
