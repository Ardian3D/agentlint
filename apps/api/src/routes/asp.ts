/**
 * PRD §23.5 Paid A2MCP Audit Endpoint — POST /asp/v1/audit
 * Payment-gated; does not accept fixtures or client price overrides.
 */

import { Router, type Request, type Response, type NextFunction } from "express";
import {
  PaymentApplicationService,
  PaymentError,
  PAYMENT_RESPONSE_HEADER,
  paidAuditIdempotencyKey,
  type PaymentRequiredBody,
} from "@agentlint/payments";
import type { PublicAuditApplicationService } from "../services/public-audit-application.js";
import type { RequestWithId } from "../middleware/request-id.js";
import { HttpError } from "../middleware/error-handler.js";

const MAX_PAYMENT_HEADER = 16_384;

export function createAspRouter(deps: {
  paymentService: PaymentApplicationService;
  auditService: PublicAuditApplicationService;
}): Router {
  const router = Router();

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
            res.status(202).json({
              error: {
                code: error.code,
                message: error.message,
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

      // Link settled payment to opaque public handle only (no internal UUID on public wire).
      await deps.paymentService.attachAudit({
        intentId: unlock.intent.id,
        publicHandle: result.body.data.publicHandle,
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
