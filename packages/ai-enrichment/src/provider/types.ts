import type { AiEnrichmentInput } from "../contracts/schemas.js";
import type { SafeProviderShapeDiagnostics } from "./safe-diagnostics.js";
import type { ProviderRequestTiming } from "./timing.js";

export type ProviderChatMessage = {
  role: "system" | "user";
  content: string;
};

export type ProviderUsage = {
  inputTokens: number | null;
  outputTokens: number | null;
};

export type ProviderCompletionResult = {
  /** Message content as string (object content is stringified by the adapter). */
  content: string;
  usage: ProviderUsage;
  model: string;
  provider: string;
  /** Provider finish_reason when available (e.g. stop, length). */
  finishReason?: string | null;
  /** Safe shape diagnostics from the successful parse path (no raw body). */
  diagnostics?: SafeProviderShapeDiagnostics | null;
  /** Safe request timing stages (no raw body/prompt). */
  timing?: ProviderRequestTiming | null;
};

export type ProviderCompleteRequest = {
  messages: ProviderChatMessage[];
  /** Optional: sanitized input for mock providers that build structured output. */
  input?: AiEnrichmentInput;
  maxOutputTokens: number;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type AiProvider = {
  readonly name: string;
  complete(request: ProviderCompleteRequest): Promise<ProviderCompletionResult>;
};

export type { ProviderRequestTiming };
