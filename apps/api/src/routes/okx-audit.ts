/**
 * Free A2MCP marketplace endpoint — POST /asp/v1/okx-audit.
 *
 * Separate from the paid x402 endpoint (POST /asp/v1/audit), which is unchanged:
 * - no Idempotency-Key required
 * - no PAYMENT-SIGNATURE / wallet / x402 challenge
 * - returns the completed deterministic audit directly with HTTP 200
 *
 * See docs/OKX_FREE_A2MCP.md for the request/response contract.
 */

import { Router, type Request, type Response, type NextFunction } from "express";
import type { RequestWithId } from "../middleware/request-id.js";
import { HttpError } from "../middleware/error-handler.js";
import {
  DEFAULT_RATE_LIMITS,
  RateLimiter,
  resolveClientIp,
  type RateLimitConstants,
} from "../services/rate-limit.js";
import type { OkxFreeAuditService } from "../services/okx-free-audit.js";

export function createOkxAuditRouter(deps: {
  service: OkxFreeAuditService;
  /** Fail-closed limiter — free synchronous audits must not run when Redis is down. */
  createRateLimiter: RateLimiter;
  rateLimits?: RateLimitConstants;
  trustProxy?: boolean;
}): Router {
  const router = Router();
  const rateLimits = deps.rateLimits ?? DEFAULT_RATE_LIMITS;

  router.post("/okx-audit", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const requestId = (req as RequestWithId).requestId ?? "unknown";
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");

      // Dedicated marketplace per-IP limit (trusted proxy policy only — arbitrary
      // X-Forwarded-For is ignored unless TRUST_PROXY is enabled). Checked before
      // any target parsing so abuse cannot reach validation or the queue.
      const clientIp = resolveClientIp(req, { trustProxy: deps.trustProxy ?? false });
      const limit = await deps.createRateLimiter.check(
        rateLimits.okxAuditPerIp ?? {
          namespace: "rl:okx:audit:ip",
          limit: 8,
          windowSeconds: 3600,
        },
        clientIp,
      );
      if (!limit.allowed) {
        if (limit.retryAfterSeconds > 0) {
          res.setHeader("Retry-After", String(limit.retryAfterSeconds));
        }
        if (limit.unavailable) {
          throw new HttpError(
            503,
            "RATE_LIMIT_UNAVAILABLE",
            "Rate limiting temporarily unavailable. Please retry shortly.",
          );
        }
        const err = new HttpError(
          429,
          "RATE_LIMITED",
          "Too many free audit requests. Please try again later.",
        );
        (err as HttpError & { retryAfterSeconds?: number }).retryAfterSeconds =
          limit.retryAfterSeconds;
        throw err;
      }

      const outcome = await deps.service.runAudit({
        body: req.body,
        requestId,
        req: {
          ip: req.ip,
          socket: req.socket,
          headers: req.headers as Record<string, string | string[] | undefined>,
        },
      });

      res.status(200).json(outcome);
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
