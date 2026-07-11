import type { NextFunction, Request, Response } from "express";
import { REQUEST_ID_HEADER, createRequestId } from "@agentlint/shared";

export type RequestWithId = Request & {
  requestId: string;
};

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = createRequestId(req.header(REQUEST_ID_HEADER));
  (req as RequestWithId).requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);
  next();
}
