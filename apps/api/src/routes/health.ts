import { Router } from "express";
import { API_SERVICE_NAME } from "@agentlint/shared";

export function createHealthRouter(version: string): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: API_SERVICE_NAME,
      version,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
