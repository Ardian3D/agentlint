import pino from "pino";

export function createLogger(level = "info") {
  return pino({
    level,
    base: { service: "agentlint-api" },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "DATABASE_URL",
        "REDIS_URL",
        "password",
        "secret",
      ],
      remove: true,
    },
  });
}

export type Logger = ReturnType<typeof createLogger>;
