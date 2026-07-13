import { Router, type Request, type Response, type NextFunction } from "express";
import type { PublicAuditApplicationService } from "../services/public-audit-application.js";
import type { RequestWithId } from "../middleware/request-id.js";
import { HttpError } from "../middleware/error-handler.js";

export function createAuditsRouter(service: PublicAuditApplicationService): Router {
  const router = Router();

  router.post("/", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const requestId = (req as RequestWithId).requestId ?? "unknown";
      const idempotencyKeyHeader = req.header("Idempotency-Key") ?? req.header("idempotency-key");
      const idempotencyKey =
        typeof idempotencyKeyHeader === "string" && idempotencyKeyHeader.trim()
          ? idempotencyKeyHeader.trim().slice(0, 256)
          : undefined;

      const result = await service.createAudit({
        body: req.body,
        idempotencyKey,
        requestId,
        req: {
          ip: req.ip,
          socket: req.socket,
          headers: req.headers as Record<string, string | string[] | undefined>,
        },
      });

      if (result.rateLimit) {
        res.setHeader("X-RateLimit-Limit", String(result.rateLimit.limit));
        res.setHeader("X-RateLimit-Remaining", String(result.rateLimit.remaining));
      }

      res.status(result.statusCode).json(result.body);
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

  router.get("/:publicHandle", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const publicHandle = String(req.params.publicHandle ?? "");
      const status = await service.getStatus(publicHandle, {
        ip: req.ip,
        socket: req.socket,
        headers: req.headers as Record<string, string | string[] | undefined>,
      });
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.status(200).json({ data: status, meta: { requestId: (req as RequestWithId).requestId } });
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
