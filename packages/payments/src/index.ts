export {
  loadX402Config,
  formatAmountForDisplay,
  summarizeRecipient,
  XLAYER_TESTNET_CAIP2,
  XLAYER_TESTNET_CHAIN_ID,
  XLAYER_TESTNET_USDT0_ADDRESS,
  XLAYER_TESTNET_USDT0_DECIMALS,
  type X402RuntimeConfig,
} from "./config/x402-config.js";

export {
  PaymentApplicationService,
  ASP_AUDIT_RESOURCE,
  type PaymentApplicationDeps,
  type PaidUnlockResult,
} from "./service/payment-application-service.js";

export {
  FacilitatorAdapter,
  type FacilitatorTransport,
  type FacilitatorAdapterOptions,
} from "./x402/facilitator-adapter.js";

export { PaymentError, toPublicPaymentMessage } from "./contracts/errors.js";

export {
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  PAYMENT_RESPONSE_HEADER,
  encodePaymentRequiredHeader,
  encodePaymentSignatureHeader,
  encodePaymentResponseHeader,
  decodePaymentSignatureHeader,
  getPaymentSignatureHeader,
  MAX_PAYMENT_SIGNATURE_HEADER_BYTES,
} from "./contracts/headers.js";

export {
  canTransitionPaymentIntent,
  unlocksPaidResource,
  assertPaymentIntentTransition,
  isTerminalPaymentIntentStatus,
} from "./contracts/state-machine.js";

export {
  X402_PROTOCOL_VERSION,
  X402_SCHEME_EXACT,
  type PaymentRequiredBody,
  type PaymentPayloadV2,
  type PaymentIntentStatus,
  type ProtectedOperationType,
} from "./contracts/types.js";

export {
  fingerprintPaymentAuthorization,
  fingerprintRequestBody,
  fingerprintRequirement,
} from "./replay/fingerprint.js";

export { assertPaymentBindings } from "./verification/binding.js";
