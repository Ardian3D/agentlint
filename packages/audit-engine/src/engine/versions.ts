import { ENGINE_VERSION as SHARED_ENGINE, SCORE_VERSION as SHARED_SCORE } from "@agentlint/shared";

/** Re-export package-level versions used on every completed audit. */
export const ENGINE_VERSION = SHARED_ENGINE;
export const SCORE_VERSION = SHARED_SCORE;

/** Max non-destructive samples per PRD §11.4 (decision: exactly 3 when safe). */
export const MAX_SAMPLE_REQUESTS = 3;
