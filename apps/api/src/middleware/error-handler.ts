import type { NextFunction, Request, Response } from "express";
import { createErrorEnvelope } from "@agentlint/shared";
import type { Logger } from "../logger.js";
import type { RequestWithId } from "./request-id.js";

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details: unknown = null,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

function getRequestId(req: Request): string {
  return (req as RequestWithId).requestId ?? "unknown";
}

export function notFoundHandler(req: Request, res: Response): void {
  const requestId = getRequestId(req);
  res.status(404).json(
    createErrorEnvelope("NOT_FOUND", `Route ${req.method} ${req.path} was not found.`, requestId),
  );
}

export function createErrorHandler(logger: Logger) {
  return function errorHandler(
    err: unknown,
    req: Request,
    res: Response,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _next: NextFunction,
  ): void {
    const requestId = getRequestId(req);

    if (err instanceof HttpError) {
      res
        .status(err.statusCode)
        .json(createErrorEnvelope(err.code, err.message, requestId, err.details));
      return;
    }

    logger.error({ err, requestId }, "Unhandled API error");
    res
      .status(500)
      .json(
        createErrorEnvelope(
          "INTERNAL_ERROR",
          "An unexpected error occurred.",
          requestId,
        ),
      );
  };
}
