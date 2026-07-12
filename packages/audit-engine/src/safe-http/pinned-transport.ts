import http from "node:http";
import https from "node:https";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { TargetSafetyError, TargetSafetyErrorCode } from "../target-guard/errors.js";
import type { ResolvedAddress } from "../target-guard/types.js";
import type { TargetSafetyGuard } from "../target-guard/target-safety-guard.js";

export type PeerVerifyFn = (peerAddress: string, allowed: ResolvedAddress[]) => void;

export type PinnedTransportArgs = {
  targetHref: string;
  protocol: "http:" | "https:";
  hostname: string;
  port: number;
  method: string;
  headers: Record<string, string>;
  body?: string | Buffer;
  allowedAddresses: ResolvedAddress[];
  /** Effective connect timeout (already min'd with remaining deadline). */
  connectTimeoutMs: number;
  /** Effective headers timeout. */
  headersTimeoutMs: number;
  /** Effective overall request abort for this hop. */
  requestTimeoutMs: number;
  /**
   * Peer verification callback.
   * Production passes guard.assertPeerAddressAllowed bound method.
   * Tests may inject a membership-only checker for loopback harnesses.
   */
  verifyPeer: PeerVerifyFn;
  /** Optional abort signal for hard total deadline. */
  signal?: AbortSignal;
};

export type PinnedTransportResult = {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  bodyStream: NodeJS.ReadableStream;
  peerAddress: string;
  /** Destroy the underlying request/socket if still open. */
  abort: () => void;
};

/**
 * Low-level pinned HTTP(S) transport.
 * Connects only to a pre-selected allowed address; TLS uses original hostname as SNI.
 * Does not use environment HTTP(S)_PROXY.
 */
export async function performPinnedRequest(
  args: PinnedTransportArgs,
): Promise<PinnedTransportResult> {
  const preferred = args.allowedAddresses.find((a) => a.family === 4) ?? args.allowedAddresses[0];
  if (!preferred) {
    throw new TargetSafetyError(
      TargetSafetyErrorCode.TARGET_DNS_EMPTY,
      "No allowed addresses for connection",
    );
  }

  if (args.signal?.aborted) {
    throw new TargetSafetyError(TargetSafetyErrorCode.TARGET_TIMEOUT, "Request aborted");
  }

  const isHttps = args.protocol === "https:";
  const lib = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    let peerAddress = preferred.address;
    let settled = false;
    let req: http.ClientRequest | null = null;
    let connectTimer: NodeJS.Timeout | null = null;
    let headersTimer: NodeJS.Timeout | null = null;

    const cleanupTimers = () => {
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      if (headersTimer) {
        clearTimeout(headersTimer);
        headersTimer = null;
      }
    };

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      try {
        req?.destroy();
      } catch {
        // ignore
      }
      reject(error instanceof Error ? error : new Error(String(error)));
    };

    const onAbort = () => {
      fail(
        new TargetSafetyError(TargetSafetyErrorCode.TARGET_TIMEOUT, "Request aborted by deadline"),
      );
    };
    args.signal?.addEventListener("abort", onAbort, { once: true });

    let connectCallbackInvoked = false;
    const safeConnectCallback = (
      callback: ((err: Error | null, stream: Socket) => void) | undefined,
      err: Error | null,
      socket?: Socket | TLSSocket,
    ) => {
      if (connectCallbackInvoked) return;
      connectCallbackInvoked = true;
      // Clear connect-phase timeout so it cannot fire as a body timeout
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      if (socket) {
        // Remove connect-only timeout from socket
        socket.setTimeout(0);
        socket.removeAllListeners("timeout");
      }
      if (err || !socket) {
        callback?.(err ?? new Error("connection failed"), undefined as unknown as Socket);
        return;
      }
      callback?.(null, socket as Socket);
    };

    /**
     * Important: do NOT return the socket from createConnection.
     * Node's Agent will immediately treat a returned socket as connected
     * (oncreate(null, socket)), skipping our peer verification.
     * Only invoke the callback after connect + verifyPeer succeed.
     */
    const createConnection = (
      _options: http.ClientRequestArgs,
      callback?: (err: Error | null, stream: Socket) => void,
    ): undefined => {
      const onReady = (err: Error | null, socket?: Socket | TLSSocket) => {
        if (err || !socket) {
          safeConnectCallback(callback, err ?? new Error("connection failed"));
          return;
        }
        const remote = socket.remoteAddress;
        if (!remote) {
          socket.destroy();
          safeConnectCallback(callback, new Error("missing remoteAddress after connect"));
          return;
        }
        peerAddress = remote;
        try {
          args.verifyPeer(peerAddress, args.allowedAddresses);
          safeConnectCallback(callback, null, socket);
        } catch (e) {
          socket.destroy();
          safeConnectCallback(callback, e instanceof Error ? e : new Error("peer mismatch"));
        }
      };

      if (isHttps) {
        const socket = tlsConnect({
          host: preferred.address,
          port: args.port,
          servername: args.hostname,
          rejectUnauthorized: true,
          ALPNProtocols: ["http/1.1"],
        });
        connectTimer = setTimeout(() => {
          socket.destroy(Object.assign(new Error("connect timeout"), { code: "ETIMEDOUT" }));
        }, args.connectTimeoutMs);
        connectTimer.unref?.();
        socket.once("secureConnect", () => onReady(null, socket));
        socket.once("error", (err) => {
          if (!connectCallbackInvoked) onReady(err);
        });
        return undefined;
      }

      const socket = netConnect({
        host: preferred.address,
        port: args.port,
      });
      connectTimer = setTimeout(() => {
        socket.destroy(Object.assign(new Error("connect timeout"), { code: "ETIMEDOUT" }));
      }, args.connectTimeoutMs);
      connectTimer.unref?.();
      socket.once("connect", () => onReady(null, socket));
      socket.once("error", (err) => {
        if (!connectCallbackInvoked) onReady(err);
      });
      return undefined;
    };

    // Override Agent.prototype.createConnection — Node uses the instance method,
    // not options.createConnection, when creating sockets.
    const agent = new lib.Agent({ keepAlive: false });
    agent.createConnection = createConnection as typeof agent.createConnection;

    req = lib.request(
      args.targetHref,
      {
        method: args.method,
        headers: args.headers,
        agent,
      },
      (res) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        args.signal?.removeEventListener("abort", onAbort);
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          bodyStream: res,
          peerAddress,
          abort: () => {
            try {
              res.destroy();
              req?.destroy();
              agent.destroy();
            } catch {
              // ignore
            }
          },
        });
      },
    );

    headersTimer = setTimeout(() => {
      fail(Object.assign(new Error("headers timeout"), { code: "ETIMEDOUT" }));
    }, args.headersTimeoutMs);
    headersTimer.unref?.();

    // Late socket errors after response should not double-settle
    req.on("error", (err) => {
      if (!settled) fail(err);
    });

    if (args.body) {
      req.write(args.body);
    }
    req.end();
  });
}

/** Production peer verify bound to TargetSafetyGuard. */
export function productionPeerVerify(guard: TargetSafetyGuard): PeerVerifyFn {
  return (peer, allowed) => {
    guard.assertPeerAddressAllowed(peer, allowed);
  };
}
