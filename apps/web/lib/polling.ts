/**
 * Bounded status polling reducer — no multi-millisecond thrashing.
 */

export type PollState =
  | { kind: "idle" }
  | { kind: "polling"; attempt: number; nextDelayMs: number }
  | { kind: "terminal"; status: string }
  | { kind: "error"; message: string; attempt: number };

export type PollAction =
  | { type: "start" }
  | { type: "tick_ok"; status: string; terminal: boolean }
  | { type: "tick_error"; message: string }
  | { type: "stop" };

export const POLL_INITIAL_DELAY_MS = 1_500;
export const POLL_MAX_DELAY_MS = 8_000;
export const POLL_MAX_ATTEMPTS = 80;

export function nextPollDelay(attempt: number): number {
  const base = POLL_INITIAL_DELAY_MS * Math.pow(1.35, Math.min(attempt, 8));
  return Math.min(POLL_MAX_DELAY_MS, Math.round(base));
}

export function isTerminalAuditStatus(status: string): boolean {
  return (
    status === "completed" || status === "failed" || status === "rejected" || status === "timed_out"
  );
}

export function pollReducer(state: PollState, action: PollAction): PollState {
  switch (action.type) {
    case "start":
      return { kind: "polling", attempt: 0, nextDelayMs: POLL_INITIAL_DELAY_MS };
    case "stop":
      if (state.kind === "terminal") return state;
      return { kind: "idle" };
    case "tick_ok":
      if (action.terminal) {
        return { kind: "terminal", status: action.status };
      }
      if (state.kind === "polling" && state.attempt + 1 >= POLL_MAX_ATTEMPTS) {
        return {
          kind: "error",
          message: "Status polling stopped after the safe attempt limit.",
          attempt: state.attempt + 1,
        };
      }
      {
        const attempt = state.kind === "polling" ? state.attempt + 1 : 1;
        return {
          kind: "polling",
          attempt,
          nextDelayMs: nextPollDelay(attempt),
        };
      }
    case "tick_error": {
      const attempt = state.kind === "polling" || state.kind === "error" ? state.attempt + 1 : 1;
      if (attempt >= POLL_MAX_ATTEMPTS) {
        return {
          kind: "error",
          message: action.message,
          attempt,
        };
      }
      return {
        kind: "polling",
        attempt,
        nextDelayMs: nextPollDelay(attempt),
      };
    }
    default:
      return state;
  }
}
