import type {
  FacilitatorSettleResult,
  FacilitatorSettleStatusResult,
  FacilitatorVerifyResult,
  PaymentPayloadV2,
  PaymentRequirementAccept,
} from "../contracts/types.js";
import { PaymentError } from "../contracts/errors.js";
import type { X402RuntimeConfig } from "../config/x402-config.js";
import {
  createOfficialOkxFacilitatorClient,
  hasOkxCredentials,
  type OfficialOkxFacilitatorClient,
  type OkxClientFactory,
} from "./okx-facilitator-client.js";

/**
 * Test-only transport injection. Production never depends on this.
 */
export type FacilitatorTransport = {
  verify: (input: {
    payload: PaymentPayloadV2;
    requirements: PaymentRequirementAccept;
  }) => Promise<FacilitatorVerifyResult>;
  settle: (input: {
    payload: PaymentPayloadV2;
    requirements: PaymentRequirementAccept;
  }) => Promise<FacilitatorSettleResult>;
  getSettleStatus?: (txHash: string) => Promise<FacilitatorSettleStatusResult>;
};

export type FacilitatorAdapterOptions = {
  config: X402RuntimeConfig;
  /** Test-only offline transport. Ignored when official client is forced. */
  transport?: FacilitatorTransport;
  /**
   * Inject official client factory (tests assert production wiring without network).
   * Production default: createOfficialOkxFacilitatorClient.
   */
  okxClientFactory?: OkxClientFactory;
  /**
   * Pre-built official client (tests).
   */
  okxClient?: OfficialOkxFacilitatorClient;
  /**
   * When true, refuse to use transport injection (production path).
   * Default: true when NODE_ENV-like config is production and enabled.
   */
  requireOfficialClient?: boolean;
};

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  code: "FACILITATOR_UNAVAILABLE",
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new PaymentError(code, "Payment facilitator timed out.", 503));
    }, ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Maps AgentLint requirement accept shape → official PaymentRequirements (amount field).
 */
export function toOfficialRequirements(req: PaymentRequirementAccept): Record<string, unknown> {
  return {
    scheme: req.scheme,
    network: req.network,
    asset: req.asset,
    amount: req.maxAmountRequired,
    payTo: req.payTo,
    maxTimeoutSeconds: req.maxTimeoutSeconds,
    extra: {
      ...(req.extra ?? {}),
      name: req.description,
      resource: req.resource,
    },
  };
}

/**
 * Maps AgentLint payload → official PaymentPayload shape when possible.
 */
export function toOfficialPayload(
  payload: PaymentPayloadV2,
  requirements: PaymentRequirementAccept,
): Record<string, unknown> {
  const accepted = payload.accepted
    ? {
        scheme: payload.accepted.scheme ?? requirements.scheme,
        network: payload.accepted.network ?? requirements.network,
        asset: payload.accepted.asset ?? requirements.asset,
        amount: payload.accepted.maxAmountRequired ?? requirements.maxAmountRequired,
        payTo: payload.accepted.payTo ?? requirements.payTo,
        maxTimeoutSeconds: requirements.maxTimeoutSeconds,
        extra: requirements.extra ?? {},
      }
    : toOfficialRequirements(requirements);

  return {
    x402Version: payload.x402Version,
    accepted,
    payload: payload.payload ?? {},
    ...(payload.scheme ? { scheme: payload.scheme } : {}),
    ...(payload.network ? { network: payload.network } : {}),
  };
}

/**
 * Isolated facilitator adapter.
 * Production: official OKXFacilitatorClient (HMAC credentials).
 * Tests: inject FacilitatorTransport or mock okxClient — never network.
 */
export class FacilitatorAdapter {
  private readonly config: X402RuntimeConfig;
  private readonly transport?: FacilitatorTransport;
  private readonly okxClient?: OfficialOkxFacilitatorClient;
  readonly mode: "official" | "transport" | "unconfigured";

  constructor(options: FacilitatorAdapterOptions) {
    this.config = options.config;
    this.transport = options.transport;

    const forceOfficial =
      options.requireOfficialClient === true ||
      (options.requireOfficialClient !== false &&
        options.config.enabled &&
        !options.transport &&
        hasOkxCredentials(options.config));

    if (options.okxClient) {
      this.okxClient = options.okxClient;
      this.mode = "official";
      return;
    }

    if (
      forceOfficial ||
      (options.config.enabled && hasOkxCredentials(options.config) && !options.transport)
    ) {
      const factory = options.okxClientFactory ?? createOfficialOkxFacilitatorClient;
      try {
        this.okxClient = factory(options.config);
        this.mode = "official";
        return;
      } catch (error) {
        if (options.transport && options.requireOfficialClient !== true) {
          // Fall through to transport for non-production harnesses
        } else {
          throw error;
        }
      }
    }

    if (options.transport) {
      this.transport = options.transport;
      this.mode = "transport";
      return;
    }

    this.mode = "unconfigured";
  }

  /** True when official OKX client is active (production path). */
  isOfficialClient(): boolean {
    return this.mode === "official" && Boolean(this.okxClient);
  }

  async verify(
    payload: PaymentPayloadV2,
    requirements: PaymentRequirementAccept,
  ): Promise<FacilitatorVerifyResult> {
    try {
      if (this.okxClient) {
        const result = await withTimeout(
          this.okxClient.verify(
            toOfficialPayload(payload, requirements),
            toOfficialRequirements(requirements),
          ),
          this.config.verifyTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
        return {
          isValid: Boolean(result.isValid),
          invalidReason: result.invalidReason,
          payer: result.payer,
        };
      }
      if (this.transport) {
        return await withTimeout(
          this.transport.verify({ payload, requirements }),
          this.config.verifyTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
      }
      throw new PaymentError("FACILITATOR_UNAVAILABLE", "No facilitator client configured.", 503);
    } catch (error) {
      if (error instanceof PaymentError) throw error;
      throw new PaymentError(
        "FACILITATOR_UNAVAILABLE",
        "Payment facilitator is temporarily unavailable.",
        503,
      );
    }
  }

  async settle(
    payload: PaymentPayloadV2,
    requirements: PaymentRequirementAccept,
  ): Promise<FacilitatorSettleResult> {
    try {
      if (this.okxClient) {
        const result = await withTimeout(
          this.okxClient.settle(
            toOfficialPayload(payload, requirements),
            toOfficialRequirements(requirements),
          ),
          this.config.settleTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
        const status = result.status;
        const pending = status === "pending" || status === "timeout";
        const success = Boolean(result.success) && status !== "pending" && status !== "timeout";
        return {
          success,
          pending: pending && !success,
          txHash: result.transaction,
          networkId: result.network,
          errorReason: result.errorReason,
        };
      }
      if (this.transport) {
        return await withTimeout(
          this.transport.settle({ payload, requirements }),
          this.config.settleTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
      }
      throw new PaymentError("FACILITATOR_UNAVAILABLE", "No facilitator client configured.", 503);
    } catch (error) {
      if (error instanceof PaymentError) throw error;
      throw new PaymentError(
        "FACILITATOR_UNAVAILABLE",
        "Payment facilitator is temporarily unavailable.",
        503,
      );
    }
  }

  /**
   * Trusted settlement status by tx hash (official OKX getSettleStatus).
   * Used by reconciliation worker — never invents success.
   */
  async getSettleStatus(txHash: string): Promise<FacilitatorSettleStatusResult> {
    try {
      if (this.okxClient) {
        const result = await withTimeout(
          this.okxClient.getSettleStatus(txHash),
          this.config.verifyTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
        return {
          success: Boolean(result.success),
          status: result.status ?? (result.success ? "success" : "pending"),
          txHash: result.transaction ?? txHash,
          networkId: result.network,
          errorReason: result.errorReason,
        };
      }
      if (this.transport?.getSettleStatus) {
        return await withTimeout(
          this.transport.getSettleStatus(txHash),
          this.config.verifyTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
      }
      throw new PaymentError("FACILITATOR_UNAVAILABLE", "Settlement status is unavailable.", 503);
    } catch (error) {
      if (error instanceof PaymentError) throw error;
      throw new PaymentError(
        "FACILITATOR_UNAVAILABLE",
        "Payment facilitator is temporarily unavailable.",
        503,
      );
    }
  }
}

/**
 * Factory used by API boundary for production wiring.
 * Tests may pass transport for offline mode.
 */
export function createFacilitatorAdapter(options: {
  config: X402RuntimeConfig;
  transport?: FacilitatorTransport;
  okxClientFactory?: OkxClientFactory;
  okxClient?: OfficialOkxFacilitatorClient;
  /** When NODE_ENV=production and X402 enabled, force official client. */
  nodeEnv?: string;
}): FacilitatorAdapter {
  const production =
    options.nodeEnv === "production" ||
    (options.config.enabled && hasOkxCredentials(options.config) && !options.transport);

  if (production && options.config.enabled && !options.transport) {
    if (!hasOkxCredentials(options.config)) {
      throw new Error(
        "Production paid mode requires OKX_API_KEY, OKX_API_SECRET (or OKX_SECRET_KEY), and OKX_API_PASSPHRASE",
      );
    }
    return new FacilitatorAdapter({
      config: options.config,
      okxClientFactory: options.okxClientFactory,
      okxClient: options.okxClient,
      requireOfficialClient: true,
    });
  }

  return new FacilitatorAdapter({
    config: options.config,
    transport: options.transport,
    okxClientFactory: options.okxClientFactory,
    okxClient: options.okxClient,
    requireOfficialClient: false,
  });
}
