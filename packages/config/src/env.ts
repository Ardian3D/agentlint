import { z } from "zod";
import { assertPersistenceHashSecret, type NodeEnvName } from "./persistence-hash-secret.js";

const booleanFromString = z.union([z.boolean(), z.string()]).transform((value) => {
  if (typeof value === "boolean") return value;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off", ""].includes(normalized)) return false;
  throw new Error(`Invalid boolean value: ${value}`);
});

export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.string().default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  WEB_BASE_URL: z.string().url().default("http://localhost:3000"),
  API_BASE_URL: z.string().url().default("http://localhost:4000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  PUBLIC_PRODUCT_MODE: z.string().default("production"),
  X402_ENABLED: booleanFromString.default(false),
  /**
   * Required in production and whenever sensitive persistence hashing is used
   * (idempotency keys, badge tokens, ownership tokens, payment references).
   * Validated by assertPersistenceHashSecret after parse.
   */
  PERSISTENCE_HASH_SECRET: z.string().optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().max(100).default(10),
  DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(10_000),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
  TEST_DATABASE_URL: z.string().optional(),
});

export type ApiEnv = z.infer<typeof apiEnvSchema> & {
  /** Always present after loadApiEnv validation. */
  PERSISTENCE_HASH_SECRET: string;
};

export const webPublicEnvSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().default("AgentLint"),
  NEXT_PUBLIC_API_BASE_URL: z.string().url().default("http://localhost:4000"),
});

export type WebPublicEnv = z.infer<typeof webPublicEnvSchema>;

export function loadApiEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  const parsed = apiEnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid API environment configuration: ${details}`);
  }

  const nodeEnv = parsed.data.NODE_ENV as NodeEnvName;
  const hashResult = assertPersistenceHashSecret(parsed.data.PERSISTENCE_HASH_SECRET, nodeEnv);

  if (hashResult.warning && nodeEnv === "development" && source.LOG_LEVEL !== "silent") {
    // Safe warning only — never print the secret.
    console.warn(`[agentlint/config] ${hashResult.warning}`);
  }

  return {
    ...parsed.data,
    PERSISTENCE_HASH_SECRET: hashResult.secret,
  };
}

export function loadWebPublicEnv(source: NodeJS.ProcessEnv = process.env): WebPublicEnv {
  const parsed = webPublicEnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid web public environment configuration: ${details}`);
  }
  return parsed.data;
}

export function getRequiredConfigStatus(
  env: Pick<ApiEnv, "DATABASE_URL" | "REDIS_URL" | "PORT" | "PERSISTENCE_HASH_SECRET" | "NODE_ENV">,
): {
  ok: boolean;
  checks: { name: string; ok: boolean; detail: string }[];
} {
  let hashOk = false;
  let hashDetail = "missing";
  try {
    assertPersistenceHashSecret(env.PERSISTENCE_HASH_SECRET, env.NODE_ENV ?? "development");
    hashOk = true;
    hashDetail = "configured";
  } catch {
    hashOk = false;
    hashDetail = "invalid_or_missing";
  }

  const checks = [
    {
      name: "DATABASE_URL",
      ok: Boolean(env.DATABASE_URL && env.DATABASE_URL.length > 0),
      detail: env.DATABASE_URL ? "configured" : "missing",
    },
    {
      name: "REDIS_URL",
      ok: Boolean(env.REDIS_URL && env.REDIS_URL.length > 0),
      detail: env.REDIS_URL ? "configured" : "missing",
    },
    {
      name: "PORT",
      ok: Number.isFinite(env.PORT) && env.PORT > 0,
      detail: Number.isFinite(env.PORT) ? String(env.PORT) : "invalid",
    },
    {
      name: "PERSISTENCE_HASH_SECRET",
      ok: hashOk,
      detail: hashDetail,
    },
  ];

  return {
    ok: checks.every((check) => check.ok),
    checks,
  };
}
