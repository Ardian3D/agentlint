import { Router, type Request, type Response, type NextFunction } from "express";
import type { PublicAuditApplicationService } from "../services/public-audit-application.js";
import type { RequestWithId } from "../middleware/request-id.js";
import { HttpError } from "../middleware/error-handler.js";

export function createReportsRouter(service: PublicAuditApplicationService): Router {
  const router = Router();

  router.get("/:publicHandle", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const publicHandle = String(req.params.publicHandle ?? "");
      const report = await service.getReport(publicHandle, {
        ip: req.ip,
        socket: req.socket,
        headers: req.headers as Record<string, string | string[] | undefined>,
      });

      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.status(200).json({
        data: report,
        meta: { requestId: (req as RequestWithId).requestId },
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
