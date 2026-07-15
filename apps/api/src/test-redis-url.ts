/**
 * Redis URL for Vitest.
 * Defaults to DB 15 so queue/rate-limit tests do not race a local `pnpm dev:api`
 * worker on DB 0 (shared docker compose Redis). Override with REDIS_URL.
 */
export function testRedisUrl(): string {
  return process.env.REDIS_URL ?? "redis://127.0.0.1:6379/15";
}
