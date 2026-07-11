import type { HttpMethod, RedirectHopMeta, TargetValidationResult } from "../target-guard/types.js";

export type SafeHttpRequest = {
  url: string;
  method?: HttpMethod;
  headers?: Record<string, string>;
  body?: string | Buffer;
  /** When false (default), redirects are not followed. */
  followRedirects?: boolean;
};

export type SafeHttpResponse = {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  /** Bounded body bytes (may be truncated if limit hit before throw). */
  body: Buffer;
  bodyByteLength: number;
  truncated: boolean;
  finalUrl: string;
  redirectChain: RedirectHopMeta[];
  timings: {
    dnsMs: number | null;
    totalMs: number;
  };
  validated: TargetValidationResult;
  /** Peer address used for the final connection. */
  peerAddress: string;
  contentType: string | null;
};

export type SafeConnectResult = {
  socket: import("node:net").Socket | import("node:tls").TLSSocket;
  peerAddress: string;
};
