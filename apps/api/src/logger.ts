import pino from "pino";

/** Paths redacted from structured logs (Phase 8 — never log secrets). */
export const LOGGER_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.Authorization",
  "req.headers.cookie",
  "req.headers['payment-signature']",
  "req.headers['PAYMENT-SIGNATURE']",
  "req.headers['payment-required']",
  "req.headers['PAYMENT-REQUIRED']",
  "req.headers['payment-response']",
  "req.headers['PAYMENT-RESPONSE']",
  "headers.authorization",
  "headers.Authorization",
  "headers.payment-signature",
  "headers.PAYMENT-SIGNATURE",
  "DATABASE_URL",
  "REDIS_URL",
  "password",
  "secret",
  "apiKey",
  "api_key",
  "DEEPSEEK_API_KEY",
  "OKX_SECRET_KEY",
  "OKX_PASSPHRASE",
  "OPERATOR_TOKEN",
  "PERSISTENCE_HASH_SECRET",
  "walletSignature",
  "paymentSignature",
  "rawBody",
  "targetBody",
] as const;

export function createLogger(level = "info") {
  return pino({
    level,
    base: { service: "agentlint-api" },
    redact: {
      paths: [...LOGGER_REDACT_PATHS],
      remove: true,
    },
  });
}

export type Logger = ReturnType<typeof createLogger>;

/**
 * Sentinel check for unit tests: ensure a log-serialized object does not
 * contain known secret patterns.
 */
export function assertNoSecretLeakage(serialized: string): void {
  const patterns = [
    /Bearer\s+[A-Za-z0-9._~+/=-]{20,}/i,
    /postgresql:\/\/[^\s"']+/i,
    /redis:\/\/[^\s"']+/i,
    /sk-[A-Za-z0-9]{20,}/,
    /PAYMENT-SIGNATURE["\s:]+[^"}\s]{20,}/i,
  ];
  for (const re of patterns) {
    if (re.test(serialized)) {
      throw new Error(`Secret leakage detected in log payload: ${re}`);
    }
  }
}
