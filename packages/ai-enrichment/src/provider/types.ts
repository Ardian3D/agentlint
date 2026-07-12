import type { AiEnrichmentInput } from "../contracts/schemas.js";

export type ProviderChatMessage = {
  role: "system" | "user";
  content: string;
};

export type ProviderUsage = {
  inputTokens: number | null;
  outputTokens: number | null;
};

export type ProviderCompletionResult = {
  content: string;
  usage: ProviderUsage;
  model: string;
  provider: string;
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
