/**
 * Immediately abort a response body stream without waiting for end.
 * Prefer destroy over unbounded drain (redirect hang fix).
 */
export function destroyResponseStream(stream: NodeJS.ReadableStream | null | undefined): void {
  if (!stream) return;
  try {
    const s = stream as NodeJS.ReadableStream & {
      destroy?: (err?: Error) => void;
      resume?: () => void;
      removeAllListeners?: () => void;
    };
    if (typeof s.destroy === "function") {
      s.destroy();
    } else if (typeof s.resume === "function") {
      // Best-effort: unpipe and dump without awaiting
      s.resume();
    }
    s.removeAllListeners?.();
  } catch {
    // ignore destroy races
  }
}
