/**
 * PRD §23.5 Paid A2MCP Audit Endpoint — POST /asp/v1/audit
 * Payment-gated; does not accept fixtures or client price overrides.
 * GET /asp/v1/payments/:requirementId/status — safe status restoration (no secrets).
 */

import { Router, type Request, type Response, type NextFunction } from "express";
import {
  PaymentApplicationService,
  PaymentError,
  PAYMENT_RESPONSE_HEADER,
  isValidRequirementId,
  paidAuditIdempotencyKey,
  type PaymentRequiredBody,
} from "@agentlint/payments";
import type { PublicAuditApplicationService } from "../services/public-audit-application.js";
import type { RequestWithId } from "../middleware/request-id.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  DEFAULT_RATE_LIMITS,
  RateLimiter,
  resolveClientIp,
  type RateLimitConstants,
} from "../services/rate-limit.js";
import type { OperationsService } from "../services/operations/operations-service.js";
import { parseTargetUrl, TargetSafetyError } from "@agentlint/audit-engine";
import { assertPublicAuditUrlPolicy } from "../services/public-url-policy.js";

const MAX_PAYMENT_HEADER = 16_384;

export function createAspRouter(deps: {
  paymentService: PaymentApplicationService;
  auditService: PublicAuditApplicationService;
  /** Optional read rate limiter for payment status polls. */
  rateLimiter?: RateLimiter;
  /** Fail-closed limiter for paid verification attempts. */
  createRateLimiter?: RateLimiter;
  rateLimits?: RateLimitConstants;
  trustProxy?: boolean;
  /** Phase 8 operational controls. */
  operations?: OperationsService;
}): Router {
  const router = Router();
  const rateLimits = deps.rateLimits ?? DEFAULT_RATE_LIMITS;

  /**
   * Safe payment status for client restoration after historical settlement_pending.
   * Never exposes internal intent/audit UUIDs, signatures, or facilitator payloads.
   */
  router.get(
    "/payments/:requirementId/status",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const requestId = (req as RequestWithId).requestId ?? "unknown";
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");

        const requirementId =
          typeof req.params.requirementId === "string" ? req.params.requirementId : "";

        if (!isValidRequirementId(requirementId)) {
          throw new HttpError(404, "NOT_FOUND", "Payment requirement not found.");
        }

        if (deps.rateLimiter) {
          const clientIp = resolveClientIp(req, { trustProxy: deps.trustProxy ?? false });
          const limit = await deps.rateLimiter.check(
            rateLimits.paymentStatusPoll ?? rateLimits.statusPoll,
            clientIp,
          );
          if (!limit.allowed && !limit.unavailable) {
            const err = new HttpError(
              429,
              "RATE_LIMITED",
              "Too many payment status requests. Please try again shortly.",
            );
            (err as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds =
              limit.retryAfterSeconds;
            res.setHeader("Retry-After", String(limit.retryAfterSeconds));
            throw err;
          }
        }

        if (!deps.paymentService.isEnabled()) {
          // Fail closed for paid status when paid mode is off — do not leak existence.
          throw new HttpError(404, "NOT_FOUND", "Payment requirement not found.");
        }

        const status = await deps.paymentService.getPublicPaymentStatus(requirementId);
        if (!status) {
          throw new HttpError(404, "NOT_FOUND", "Payment requirement not found.");
        }

        // Enrich with audit product status when handle is attached (safe public fields only).
        // Only emit statusUrl/reportUrl after the audit row is durably queryable.
        // reportUrl only when reportReady; never fabricate absolute redirects.
        let auditStatus: string | null = null;
        let auditProductStatus: string | null = null;
        let auditReady = status.auditReady;
        let publicHandle = status.publicHandle;
        let statusUrl: string | null = null;
        let reportUrl: string | null = null;

        if (status.publicHandle) {
          try {
            const view = await deps.auditService.getStatus(status.publicHandle, {
              ip: req.ip,
              socket: { remoteAddress: req.socket?.remoteAddress },
              headers: req.headers as Record<string, string | string[] | undefined>,
            });
            // Prefer the handle returned by the audit row (authority).
            publicHandle = view.publicHandle;
            auditStatus = view.status;
            auditProductStatus = view.status;
            auditReady = true;
            statusUrl = `/audits/${view.publicHandle}`;
            if (view.reportReady || view.status === "completed") {
              // reportReady is authoritative; completed without report still gets statusUrl.
              if (view.reportReady) {
                reportUrl = `/reports/${view.publicHandle}`;
              }
            }
          } catch (error) {
            // True 404: handle not queryable yet — do not emit URLs; keep polling.
            // Non-404 (timeout/5xx): keep auditReady from intent but omit unverified URLs.
            const isNotFound =
              error instanceof HttpError
                ? error.statusCode === 404
                : Boolean(
                    error &&
                    typeof error === "object" &&
                    "statusCode" in error &&
                    (error as { statusCode?: number }).statusCode === 404,
                  );
            if (isNotFound) {
              auditReady = false;
              publicHandle = null;
              statusUrl = null;
              reportUrl = null;
              auditStatus = null;
              auditProductStatus = null;
            } else {
              // Transient failure: keep handle from intent for restore, statusUrl only as relative.
              statusUrl = status.statusUrl;
              reportUrl = null;
              auditStatus = null;
              auditProductStatus = null;
            }
          }
        }

        res.status(200).json({
          data: {
            ...status,
            auditReady,
            publicHandle,
            statusUrl,
            reportUrl,
            auditStatus,
            auditProductStatus,
          },
          meta: { requestId, testnet: true },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post("/audit", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const requestId = (req as RequestWithId).requestId ?? "unknown";

      // Fail closed when paid mode is off (before other validation).
      if (!deps.paymentService.isEnabled()) {
        throw new HttpError(
          503,
          "PAYMENT_DISABLED",
          "Paid audit mode is not enabled. Use the free preview path or enable X402 testnet config.",
        );
      }

      const idempotencyKeyHeader = req.header("Idempotency-Key") ?? req.header("idempotency-key");
      const idempotencyKey =
        typeof idempotencyKeyHeader === "string" && idempotencyKeyHeader.trim()
          ? idempotencyKeyHeader.trim().slice(0, 256)
          : undefined;

      // Paid ASP requires Idempotency-Key for replay/recovery safety.
      if (!idempotencyKey) {
        throw new HttpError(
          400,
          "IDEMPOTENCY_KEY_REQUIRED",
          "Idempotency-Key header is required for paid audit requests.",
        );
      }

      if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
        for (const key of [
          "price",
          "amount",
          "payTo",
          "recipient",
          "asset",
          "network",
          "chainId",
          "txHash",
          "transactionHash",
          "paymentStatus",
          "fixtureName",
        ]) {
          if (key in (req.body as object)) {
            throw new HttpError(400, "INVALID_REQUEST", `Field '${key}' is not allowed.`);
          }
        }
      }

      const paymentHeader =
        req.header("PAYMENT-SIGNATURE") ?? req.header("payment-signature") ?? undefined;
      if (paymentHeader && Buffer.byteLength(paymentHeader, "utf8") > MAX_PAYMENT_HEADER) {
        throw new HttpError(400, "PAYMENT_HEADER_TOO_LARGE", "Payment header is too large.");
      }

      // Phase 8: paid intake pause blocks NEW challenges only.
      // Existing signature submission / settlement must continue (not abandoned).
      const isNewChallengePath = !paymentHeader;
      if (isNewChallengePath && deps.operations) {
        const paidIntake = await deps.operations.assertPaidIntakeAllowed();
        if (!paidIntake.allowed) {
          const err = new HttpError(503, "INTAKE_PAUSED", paidIntake.message, {
            retryAfterSeconds: paidIntake.retryAfterSeconds,
          });
          (err as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds =
            paidIntake.retryAfterSeconds;
          res.setHeader("Retry-After", String(paidIntake.retryAfterSeconds));
          throw err;
        }

        // Denylist before challenge — never charge for a denied target.
        const targetUrl =
          req.body &&
          typeof req.body === "object" &&
          typeof (req.body as { targetUrl?: unknown }).targetUrl === "string"
            ? (req.body as { targetUrl: string }).targetUrl
            : "";
        if (targetUrl) {
          const urlPolicy = assertPublicAuditUrlPolicy(targetUrl);
          if (urlPolicy.ok) {
            let hostname = "";
            try {
              hostname = parseTargetUrl(urlPolicy.sanitizedUrl, {
                allowedPorts: [80, 443],
                allowIpLiterals: false,
              }).hostnameAscii;
            } catch (error) {
              if (error instanceof TargetSafetyError) {
                // Let payment service / later path surface target errors consistently.
              } else {
                // ignore parse here; payment path validates body
              }
            }
            if (hostname) {
              const deny = await deps.operations.checkTargetDenylist({
                hostname,
                origin: urlPolicy.sanitizedUrl,
              });
              if (deny.blocked) {
                throw new HttpError(
                  403,
                  "TARGET_NOT_AVAILABLE",
                  "This target is not available for auditing.",
                );
              }
            }
          }
        }
      }

      // Fail-closed verify rate limit when signature present.
      if (paymentHeader && deps.createRateLimiter) {
        const clientIp = resolveClientIp(req, { trustProxy: deps.trustProxy ?? false });
        const vLimit = await deps.createRateLimiter.check(
          rateLimits.paymentVerifyPerIp ?? {
            namespace: "rl:payment:verify:ip",
            limit: 30,
            windowSeconds: 60,
          },
          clientIp,
        );
        if (!vLimit.allowed) {
          if (vLimit.retryAfterSeconds > 0) {
            res.setHeader("Retry-After", String(vLimit.retryAfterSeconds));
          }
          if (vLimit.unavailable) {
            throw new HttpError(
              503,
              "RATE_LIMIT_UNAVAILABLE",
              "Rate limiting temporarily unavailable. Please retry shortly.",
            );
          }
          throw new HttpError(429, "RATE_LIMITED", "Too many payment verification attempts.");
        }
      }

      let unlock;
      try {
        unlock = await deps.paymentService.verifyAndSettle({
          headers: req.headers as Record<string, string | string[] | undefined>,
          body: req.body,
          idempotencyKey,
          requestId,
        });
      } catch (error) {
        if (error instanceof PaymentError) {
          if (
            error.code === "PAYMENT_REQUIRED" &&
            error.details &&
            typeof error.details === "object"
          ) {
            const challenge = (
              error.details as {
                challenge?: { body: PaymentRequiredBody; headers: Record<string, string> };
              }
            ).challenge;
            if (challenge) {
              for (const [k, v] of Object.entries(challenge.headers)) {
                res.setHeader(k, v);
              }
              res.status(402).json({
                error: {
                  code: "PAYMENT_REQUIRED",
                  message: challenge.body.message,
                  details: {
                    x402Version: challenge.body.x402Version,
                    // Full accepts for official buyer ExactEvmScheme (no secrets).
                    accepts: challenge.body.accepts,
                    resource: challenge.body.resource,
                    testnet: true,
                    networkLabel: challenge.body.networkLabel,
                    assetSymbol: challenge.body.assetSymbol,
                    amountDisplay: challenge.body.amountDisplay,
                    recipientSummary: challenge.body.recipientSummary,
                    expiresAt: challenge.body.expiresAt,
                    requirementId: challenge.body.requirementId,
                  },
                },
                meta: { requestId, paymentStatus: "required" },
              });
              return;
            }
          }
          if (error.code === "PAYMENT_SETTLEMENT_PENDING") {
            const requirementId =
              error.details &&
              typeof error.details === "object" &&
              "requirementId" in error.details &&
              typeof (error.details as { requirementId?: unknown }).requirementId === "string"
                ? (error.details as { requirementId: string }).requirementId
                : undefined;
            res.setHeader("Cache-Control", "no-store");
            res.status(202).json({
              error: {
                code: error.code,
                message: error.message,
                details: requirementId ? { requirementId } : undefined,
              },
              meta: { requestId, paymentStatus: "settlement_pending" },
            });
            return;
          }
          const status = error.httpStatus >= 400 ? error.httpStatus : 400;
          throw new HttpError(status, error.code, error.message);
        }
        throw error;
      }

      // Stable payment→audit binding (same key used by settled-without-audit recovery).
      // Client Idempotency-Key still binds the payment intent; audit uses requirement id.
      const auditIdempotencyKey = paidAuditIdempotencyKey(unlock.intent);
      const result = await deps.auditService.createAudit({
        body: req.body,
        idempotencyKey: auditIdempotencyKey,
        requestId,
        req: {
          ip: req.ip,
          socket: req.socket,
          headers: req.headers as Record<string, string | string[] | undefined>,
        },
      });

      // Link settled payment to opaque public handle + internal audit UUID (server-side only).
      await deps.paymentService.attachAudit({
        intentId: unlock.intent.id,
        publicHandle: result.body.data.publicHandle,
        auditId: result.auditId,
      });

      if (unlock.paymentResponseHeader) {
        res.setHeader(PAYMENT_RESPONSE_HEADER, unlock.paymentResponseHeader);
      }
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");

      res.status(result.statusCode).json({
        ...result.body,
        meta: {
          ...result.body.meta,
          paymentStatus: "settled",
          testnet: true,
        },
      });
    } catch (error) {
      if (error instanceof HttpError && (error.statusCode === 429 || error.statusCode === 503)) {
        const retry = (error as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds;
        if (retry && retry > 0) {
          res.setHeader("Retry-After", String(retry));
        }
      }
      next(error);
    }
  });

  return router;
}
