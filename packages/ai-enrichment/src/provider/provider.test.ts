import { describe, expect, it, vi } from "vitest";
import { AiErrorCode } from "../contracts/error-codes.js";
import { createDeepSeekClient, createDeepSeekClientForTests } from "./deepseek-client.js";
import { AiProviderError, sanitizeProviderErrorMessage } from "./errors.js";
import { createMockProvider } from "./mock-provider.js";
import { PHASE4_FIXTURE_REPORTS } from "../fixtures/deterministic-reports.js";
import { buildSanitizedAiInput } from "../prompt/sanitize-input.js";

describe("provider error sanitization", () => {
  it("redacts bearer tokens and long secrets from messages", () => {
    const msg = sanitizeProviderErrorMessage(
      "failed Bearer abcdefghijklmnop q sk-abcdefghijklmnop and " + "x".repeat(50),
    );
    expect(msg).not.toMatch(/Bearer abcdef/);
    expect(msg).not.toMatch(/sk-abcdefgh/);
  });

  it("AiProviderError never includes api key fields", () => {
    const err = new AiProviderError(AiErrorCode.AI_PROVIDER_AUTH, "auth failed key=sekrit");
    expect(err.code).toBe(AiErrorCode.AI_PROVIDER_AUTH);
    expect(JSON.stringify(err)).not.toMatch(/DEEPSEEK_API_KEY/);
  });
});

describe("DeepSeek client config", () => {
  it("rejects non-HTTPS base URL", () => {
    expect(() =>
      createDeepSeekClient({
        apiKey: "test-key",
        baseUrl: "http://api.deepseek.com",
        model: "deepseek-v4-flash",
      }),
    ).toThrow(/HTTPS/i);
  });

  it("rejects credentialed base URL", () => {
    expect(() =>
      createDeepSeekClient({
        apiKey: "test-key",
        baseUrl: "https://user:pass@api.deepseek.com",
        model: "deepseek-v4-flash",
      }),
    ).toThrow(/credentials/i);
  });

  it("rejects missing API key", () => {
    expect(() =>
      createDeepSeekClient({
        apiKey: "",
        baseUrl: "https://api.deepseek.com",
        model: "deepseek-v4-flash",
      }),
    ).toThrow(/API_KEY/i);
  });

  it("maps 429 to retryable rate limit", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response("rate", { status: 429 });
    }) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      fetchImpl,
    });
    await expect(
      client.complete({
        messages: [{ role: "system", content: "x" }],
        maxOutputTokens: 100,
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_RATE_LIMITED, retryable: true });
  });

  it("maps abort to timeout", async () => {
    const fetchImpl = vi.fn(async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      fetchImpl,
    });
    await expect(
      client.complete({
        messages: [{ role: "system", content: "x" }],
        maxOutputTokens: 100,
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_TIMEOUT });
  });

  it("streams and rejects oversized success body", async () => {
    const big = "x".repeat(500);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big));
        controller.close();
      },
    });
    const fetchImpl = vi.fn(
      async () => new Response(stream, { status: 200 }),
    ) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      maxResponseBytes: 100,
      fetchImpl,
    });
    await expect(
      client.complete({
        messages: [{ role: "system", content: "x" }],
        maxOutputTokens: 100,
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_OVERSIZED_OUTPUT });
  });

  it("returns actual provider model from envelope", async () => {
    const body = JSON.stringify({
      model: "deepseek-returned-model-vX",
      choices: [{ message: { content: JSON.stringify({ ok: true }) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 11, completion_tokens: 22 },
    });
    const fetchImpl = vi.fn(
      async () => new Response(body, { status: 200 }),
    ) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "configured-model",
      fetchImpl,
    });
    const result = await client.complete({
      messages: [{ role: "system", content: "x" }],
      maxOutputTokens: 100,
      timeoutMs: 1000,
    });
    expect(result.model).toBe("deepseek-returned-model-vX");
    expect(result.usage.inputTokens).toBe(11);
    expect(result.usage.outputTokens).toBe(22);
    expect(result.finishReason).toBe("stop");
  });

  it("maps non-JSON HTTP envelope to AI_PROVIDER_NON_JSON_ENVELOPE", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("<html>oops</html>", { status: 200 }),
    ) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      fetchImpl,
    });
    await expect(
      client.complete({
        messages: [{ role: "system", content: "x" }],
        maxOutputTokens: 100,
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_PROVIDER_NON_JSON_ENVELOPE });
  });

  it("maps empty HTTP 200 body to AI_PROVIDER_NON_JSON_ENVELOPE (not content JSON)", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("", { status: 200, headers: { "content-type": "application/json" } }),
    ) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      fetchImpl,
    });
    await expect(
      client.complete({
        messages: [{ role: "system", content: "x" }],
        maxOutputTokens: 100,
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({
      code: AiErrorCode.AI_PROVIDER_NON_JSON_ENVELOPE,
      diagnostics: expect.objectContaining({ stage: "envelope_empty_body", responseByteLength: 0 }),
    });
  });

  it("does not treat abort-during-body-read as empty envelope JSON", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const signal = init?.signal as AbortSignal | undefined;
      // Headers "arrive" immediately; body hangs until abort cancels the stream.
      const stream = new ReadableStream<Uint8Array>({
        start() {
          /* wait for cancel */
        },
      });
      // Mirror production race: abort arrives while body is open.
      if (signal) {
        // no-op; client owns the timeout abort
      }
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      fetchImpl,
    });
    await expect(
      client.complete({
        messages: [{ role: "system", content: "x" }],
        maxOutputTokens: 100,
        timeoutMs: 30,
      }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_TIMEOUT });
  });

  it("maps 400 model/request rejection to AI_CONFIG_INVALID not malformed JSON", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 400 }),
    ) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "bad-model",
      fetchImpl,
    });
    await expect(
      client.complete({
        messages: [{ role: "system", content: "x" }],
        maxOutputTokens: 100,
        timeoutMs: 1000,
      }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_CONFIG_INVALID, httpStatus: 400 });
  });

  it("sends non-streaming json_object request body", async () => {
    let requestBody = "";
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      requestBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const client = createDeepSeekClientForTests({
      apiKey: "test-key-not-real",
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-v4-flash",
      fetchImpl,
    });
    await client.complete({
      messages: [{ role: "user", content: "x" }],
      maxOutputTokens: 50,
      timeoutMs: 1000,
    });
    const parsed = JSON.parse(requestBody) as Record<string, unknown>;
    expect(parsed.stream).toBe(false);
    expect(parsed.response_format).toEqual({ type: "json_object" });
    expect(parsed.model).toBe("deepseek-v4-flash");
    expect(parsed.max_tokens).toBe(50);
  });
});

describe("mock provider", () => {
  it("is deterministic for same input", async () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.stack_trace);
    const a = createMockProvider();
    const b = createMockProvider();
    const r1 = await a.complete({
      messages: [],
      input,
      maxOutputTokens: 100,
      timeoutMs: 1000,
    });
    const r2 = await b.complete({
      messages: [],
      input,
      maxOutputTokens: 100,
      timeoutMs: 1000,
    });
    expect(r1.content).toBe(r2.content);
  });

  it("counts calls", async () => {
    const input = buildSanitizedAiInput(PHASE4_FIXTURE_REPORTS.healthy_json);
    const p = createMockProvider({ behavior: { kind: "timeout" } });
    await expect(
      p.complete({ messages: [], input, maxOutputTokens: 10, timeoutMs: 10 }),
    ).rejects.toBeTruthy();
    expect(p.callCount).toBe(1);
  });
});
