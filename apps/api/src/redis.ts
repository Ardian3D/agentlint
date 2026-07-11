import { Redis } from "ioredis";

export type RedisClient = {
  client: Redis;
  ping: () => Promise<{ ok: true } | { ok: false; error: string }>;
  close: () => Promise<void>;
};

export function createRedisClient(redisUrl: string): RedisClient {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    lazyConnect: true,
    connectTimeout: 3000,
  });

  client.on("error", () => {
    // Errors are surfaced via ping/readiness; avoid noisy unhandled events.
  });

  return {
    client,
    async ping() {
      try {
        if (client.status === "wait" || client.status === "end") {
          await client.connect();
        }
        const result = await client.ping();
        if (result !== "PONG") {
          return { ok: false as const, error: "unexpected redis ping response" };
        }
        return { ok: true as const };
      } catch (error) {
        const message = error instanceof Error ? error.message : "redis ping failed";
        return { ok: false as const, error: sanitizeRedisError(message) };
      }
    },
    async close() {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
    },
  };
}

function sanitizeRedisError(message: string): string {
  return message.replace(/redis:\/\/[^\s]+/gi, "[redacted-redis-url]");
}
