import { describe, expect, it, vi } from "vitest";
import { AiErrorCode } from "../contracts/error-codes.js";
import { readBoundedResponseText } from "./bounded-stream-reader.js";

function streamResponse(chunks: Uint8Array[], status = 200): Response {
  let i = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(chunks[i]!);
        i += 1;
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, { status });
}

describe("readBoundedResponseText", () => {
  it("accepts a small response", async () => {
    const text = await readBoundedResponseText(
      streamResponse([new TextEncoder().encode('{"ok":true}')]),
      1000,
    );
    expect(text).toBe('{"ok":true}');
  });

  it("accepts a chunked response exactly at the limit", async () => {
    const a = new TextEncoder().encode("aa");
    const b = new TextEncoder().encode("bb");
    const text = await readBoundedResponseText(streamResponse([a, b]), 4);
    expect(text).toBe("aabb");
  });

  it("rejects one byte over the limit without buffering the rest", async () => {
    const cancelSpy = vi.fn();
    let pullCount = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pullCount += 1;
        if (pullCount === 1) {
          controller.enqueue(new TextEncoder().encode("12345"));
        } else if (pullCount === 2) {
          controller.enqueue(new TextEncoder().encode("EXTRA_SHOULD_NOT_MATTER"));
        } else {
          controller.close();
        }
      },
      cancel: cancelSpy,
    });
    const response = new Response(stream, { status: 200 });
    await expect(readBoundedResponseText(response, 4)).rejects.toMatchObject({
      code: AiErrorCode.AI_OVERSIZED_OUTPUT,
    });
    expect(cancelSpy).toHaveBeenCalled();
  });

  it("cancels an infinite stream before reading the whole body", async () => {
    let enqueued = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        enqueued += 1;
        controller.enqueue(new Uint8Array(100).fill(0x61));
        // never close — infinite
      },
    });
    const response = new Response(stream, { status: 200 });
    await expect(readBoundedResponseText(response, 250)).rejects.toMatchObject({
      code: AiErrorCode.AI_OVERSIZED_OUTPUT,
    });
    // Should stop after a few chunks (250/100 = 3), not run forever
    expect(enqueued).toBeLessThan(20);
  });

  it("bounds large error responses too", async () => {
    const big = new Uint8Array(500).fill(0x65);
    await expect(readBoundedResponseText(streamResponse([big], 500), 100)).rejects.toMatchObject({
      code: AiErrorCode.AI_OVERSIZED_OUTPUT,
    });
  });

  it("throws AI_TIMEOUT when abort fires before any body chunk (does not return empty)", async () => {
    const controller = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start() {
        // never enqueue — wait until cancelled
      },
      cancel() {
        // stream cancelled by abort handler
      },
    });
    const response = new Response(stream, { status: 200 });
    const pending = readBoundedResponseText(response, 1000, { signal: controller.signal });
    // Abort shortly after start — cancel resolves read() as done without error.
    setTimeout(() => controller.abort(), 5);
    await expect(pending).rejects.toMatchObject({ code: AiErrorCode.AI_TIMEOUT });
  });

  it("throws AI_TIMEOUT when abort fires after partial chunks (does not return partial)", async () => {
    const controller = new AbortController();
    let pullCount = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controllerStream) {
        pullCount += 1;
        if (pullCount === 1) {
          controllerStream.enqueue(new TextEncoder().encode('{"partial":'));
          // Abort after first chunk so remaining body is cancelled.
          controller.abort();
          // Hang until cancel — do not close as a successful full body.
          await new Promise(() => undefined);
        }
      },
    });
    const response = new Response(stream, { status: 200 });
    await expect(
      readBoundedResponseText(response, 1000, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_TIMEOUT });
  });

  it("throws AI_TIMEOUT when signal already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const response = streamResponse([new TextEncoder().encode("{}")]);
    await expect(
      readBoundedResponseText(response, 1000, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: AiErrorCode.AI_TIMEOUT });
  });
});
