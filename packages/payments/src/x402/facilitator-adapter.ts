import type {
  FacilitatorSettleResult,
  FacilitatorVerifyResult,
  PaymentPayloadV2,
  PaymentRequirementAccept,
} from "../contracts/types.js";
import { PaymentError } from "../contracts/errors.js";
import type { X402RuntimeConfig } from "../config/x402-config.js";

export type FacilitatorTransport = {
  verify: (input: {
    payload: PaymentPayloadV2;
    requirements: PaymentRequirementAccept;
  }) => Promise<FacilitatorVerifyResult>;
  settle: (input: {
    payload: PaymentPayloadV2;
    requirements: PaymentRequirementAccept;
  }) => Promise<FacilitatorSettleResult>;
};

export type FacilitatorAdapterOptions = {
  config: X402RuntimeConfig;
  transport?: FacilitatorTransport;
  /** Injected fetch for production HTTP facilitator (tests must not use network). */
  fetchImpl?: typeof fetch;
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
 * Isolated facilitator adapter.
 * Production: optional HTTP transport (never used by automated tests).
 * Tests: inject FacilitatorTransport only.
 */
export class FacilitatorAdapter {
  private readonly config: X402RuntimeConfig;
  private readonly transport?: FacilitatorTransport;
  private readonly fetchImpl?: typeof fetch;

  constructor(options: FacilitatorAdapterOptions) {
    this.config = options.config;
    this.transport = options.transport;
    this.fetchImpl = options.fetchImpl;
  }

  async verify(
    payload: PaymentPayloadV2,
    requirements: PaymentRequirementAccept,
  ): Promise<FacilitatorVerifyResult> {
    try {
      if (this.transport) {
        return await withTimeout(
          this.transport.verify({ payload, requirements }),
          this.config.verifyTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
      }
      return await withTimeout(
        this.httpVerify(payload, requirements),
        this.config.verifyTimeoutMs,
        "FACILITATOR_UNAVAILABLE",
      );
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
      if (this.transport) {
        return await withTimeout(
          this.transport.settle({ payload, requirements }),
          this.config.settleTimeoutMs,
          "FACILITATOR_UNAVAILABLE",
        );
      }
      return await withTimeout(
        this.httpSettle(payload, requirements),
        this.config.settleTimeoutMs,
        "FACILITATOR_UNAVAILABLE",
      );
    } catch (error) {
      if (error instanceof PaymentError) throw error;
      throw new PaymentError(
        "FACILITATOR_UNAVAILABLE",
        "Payment facilitator is temporarily unavailable.",
        503,
      );
    }
  }

  private async httpVerify(
    payload: PaymentPayloadV2,
    requirements: PaymentRequirementAccept,
  ): Promise<FacilitatorVerifyResult> {
    if (!this.fetchImpl) {
      throw new PaymentError(
        "FACILITATOR_UNAVAILABLE",
        "No facilitator transport configured.",
        503,
      );
    }
    // Placeholder HTTP path — production deployments should prefer official OKXFacilitatorClient
    // wired at the API boundary. Automated tests always inject transport.
    const url = new URL("/x402/verify", this.config.facilitatorUrl);
    const res = await this.fetchImpl(url.toString(), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        x402Version: payload.x402Version,
        paymentPayload: payload,
        paymentRequirements: requirements,
      }),
      signal: AbortSignal.timeout(this.config.verifyTimeoutMs),
      redirect: "error",
    });
    if (res.status === 429) {
      throw new PaymentError("FACILITATOR_UNAVAILABLE", "Facilitator rate limited.", 503);
    }
    if (!res.ok) {
      throw new PaymentError("PAYMENT_VERIFICATION_FAILED", "Verification failed.", 502);
    }
    const body = (await res.json()) as {
      isValid?: boolean;
      invalidReason?: string;
      payer?: string;
    };
    return {
      isValid: Boolean(body.isValid),
      invalidReason: body.invalidReason,
      payer: body.payer,
    };
  }

  private async httpSettle(
    payload: PaymentPayloadV2,
    requirements: PaymentRequirementAccept,
  ): Promise<FacilitatorSettleResult> {
    if (!this.fetchImpl) {
      throw new PaymentError(
        "FACILITATOR_UNAVAILABLE",
        "No facilitator transport configured.",
        503,
      );
    }
    const url = new URL("/x402/settle", this.config.facilitatorUrl);
    const res = await this.fetchImpl(url.toString(), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        x402Version: payload.x402Version,
        paymentPayload: payload,
        paymentRequirements: requirements,
      }),
      signal: AbortSignal.timeout(this.config.settleTimeoutMs),
      redirect: "error",
    });
    if (res.status === 429) {
      throw new PaymentError("FACILITATOR_UNAVAILABLE", "Facilitator rate limited.", 503);
    }
    if (!res.ok) {
      throw new PaymentError("PAYMENT_SETTLEMENT_FAILED", "Settlement failed.", 502);
    }
    const body = (await res.json()) as {
      success?: boolean;
      pending?: boolean;
      transaction?: string;
      txHash?: string;
      networkId?: string;
      errorReason?: string;
    };
    return {
      success: Boolean(body.success),
      pending: Boolean(body.pending),
      txHash: body.txHash ?? body.transaction,
      networkId: body.networkId,
      errorReason: body.errorReason,
    };
  }
}
