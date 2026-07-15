import { describe, expect, it } from "vitest";
import { AiErrorCode } from "../contracts/error-codes.js";
import { parseOpenAiCompatibleEnvelope } from "./deepseek-client.js";
import {
  extractJsonObjectText,
  extractSingleBalancedObject,
  normalizeMessageContent,
  parseProviderJson,
  stripSingleMarkdownJsonFence,
} from "./response-parser.js";
import { emptyDiagnostics } from "./safe-diagnostics.js";

const base = () =>
  emptyDiagnostics({
    httpStatus: 200,
    contentType: "application/json",
    responseByteLength: 100,
  });

describe("content extraction", () => {
  it("accepts plain JSON object", () => {
    const text = extractJsonObjectText('{"a":1}', 10_000);
    expect(text).toBe('{"a":1}');
    expect(parseProviderJson('{"a":1}', 10_000)).toEqual({ a: 1 });
  });

  it("accepts single Markdown JSON fence", () => {
    const raw = '```json\n{"a":1}\n```';
    expect(stripSingleMarkdownJsonFence(raw)).toBe('{"a":1}');
    expect(parseProviderJson(raw, 10_000)).toEqual({ a: 1 });
  });

  it("trims whitespace", () => {
    expect(parseProviderJson('  \n{"a":1}\n  ', 10_000)).toEqual({ a: 1 });
  });

  it("rejects prose-only", () => {
    try {
      extractJsonObjectText("hello world", 10_000);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_JSON_INVALID);
    }
  });

  it("rejects multiple JSON objects", () => {
    try {
      extractJsonObjectText('{"a":1}{"b":2}', 10_000);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_JSON_INVALID);
    }
  });

  it("rejects prose wrapping a JSON object", () => {
    try {
      extractJsonObjectText('Here you go: {"a":1}', 10_000);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_JSON_INVALID);
    }
  });

  it("classifies truncated braces", () => {
    const r = extractSingleBalancedObject('{"a":');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("truncated");
    try {
      extractJsonObjectText('{"a":', 10_000);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_TRUNCATED);
    }
  });

  it("normalizes object content via stringify", () => {
    const s = normalizeMessageContent({ schemaVersion: "ai-enrichment-v1" });
    expect(JSON.parse(s)).toEqual({ schemaVersion: "ai-enrichment-v1" });
  });

  it("rejects unexpected content types", () => {
    try {
      normalizeMessageContent(42);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_NOT_STRING_OR_OBJECT);
    }
  });

  it("rejects missing content", () => {
    try {
      normalizeMessageContent(null);
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_MISSING);
    }
  });
});

describe("OpenAI-compatible envelope parsing", () => {
  it("accepts valid envelope + plain JSON content", () => {
    const body = JSON.stringify({
      model: "deepseek-v4-flash",
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
      usage: { prompt_tokens: 5, completion_tokens: 7 },
    });
    const r = parseOpenAiCompatibleEnvelope(body, "configured", base());
    expect(r.content).toBe('{"ok":true}');
    expect(r.usage.inputTokens).toBe(5);
    expect(r.finishReason).toBe("stop");
    expect(r.diagnostics?.envelopeJsonOk).toBe(true);
  });

  it("accepts content that is already an object", () => {
    const body = JSON.stringify({
      choices: [{ message: { content: { ok: true } }, finish_reason: "stop" }],
    });
    const r = parseOpenAiCompatibleEnvelope(body, "configured", base());
    expect(JSON.parse(r.content)).toEqual({ ok: true });
    expect(r.diagnostics?.contentValueType).toBe("object");
  });

  it("rejects non-JSON envelope", () => {
    try {
      parseOpenAiCompatibleEnvelope("not-json", "m", base());
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_PROVIDER_NON_JSON_ENVELOPE);
      expect((e as { diagnostics?: { stage?: string } }).diagnostics?.stage).toBe(
        "envelope_json_parse",
      );
    }
  });

  it("rejects missing choices", () => {
    try {
      parseOpenAiCompatibleEnvelope(JSON.stringify({ id: "x" }), "m", base());
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_PROVIDER_ENVELOPE_INVALID);
    }
  });

  it("rejects missing message content", () => {
    try {
      parseOpenAiCompatibleEnvelope(
        JSON.stringify({ choices: [{ message: {}, finish_reason: "stop" }] }),
        "m",
        base(),
      );
      expect.fail("should throw");
    } catch (e) {
      expect((e as { code: string }).code).toBe(AiErrorCode.AI_CONTENT_MISSING);
    }
  });

  it("does not include raw body in error diagnostics", () => {
    try {
      parseOpenAiCompatibleEnvelope('SECRET_BODY_SHOULD_NOT_APPEAR {"no', "m", base());
      expect.fail("should throw");
    } catch (e) {
      const err = e as { diagnostics?: unknown; message?: string };
      expect(JSON.stringify(err.diagnostics ?? {})).not.toMatch(/SECRET_BODY/);
      expect(err.message).not.toMatch(/SECRET_BODY/);
    }
  });
});
