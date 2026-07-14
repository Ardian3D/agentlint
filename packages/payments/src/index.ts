export {
  loadX402Config,
  formatAmountForDisplay,
  summarizeRecipient,
  XLAYER_TESTNET_CAIP2,
  XLAYER_TESTNET_CHAIN_ID,
  XLAYER_TESTNET_USDT0_ADDRESS,
  XLAYER_TESTNET_USDT0_DECIMALS,
  XLAYER_TESTNET_USDT0_EIP712_NAME,
  XLAYER_TESTNET_USDT0_EIP712_VERSION,
  type X402RuntimeConfig,
} from "./config/x402-config.js";

export {
  DEFAULT_X402_EXPLORER_TX_BASE_URL,
  SETTLEMENT_TX_HASH_RE,
  parseExplorerTxBaseUrl,
  buildExplorerTxUrl,
  isValidSettlementTxHash,
  shortenTxHash,
} from "./config/explorer.js";

export {
  buildPublicPaymentProof,
  displayAssetSymbol,
  formatProofAmountDisplay,
  type PublicPaymentProof,
} from "./service/payment-proof.js";

export {
  PaymentApplicationService,
  ASP_AUDIT_RESOURCE,
  PAYMENT_OWNER_LEASE_MS,
  buildRequestSnapshot,
  parseRequestSnapshot,
  isValidRequirementId,
  type PaymentApplicationDeps,
  type PaidUnlockResult,
  type PublicPaymentStatusView,
} from "./service/payment-application-service.js";

export {
  PaymentReconciliationService,
  RECONCILE_LEASE_MS,
  RECONCILE_MAX_ATTEMPTS,
  type PaymentReconciliationDeps,
  type ReconcileSweepResult,
} from "./service/payment-reconciliation-service.js";

export {
  SettledAuditRecoveryService,
  paidAuditIdempotencyKey,
  recoveryIdempotencyKey,
  RECOVERY_GRACE_MS,
  type SettledAuditRecoveryDeps,
  type CreateAuditFromPayment,
  type RecoverySweepResult,
} from "./service/settled-audit-recovery-service.js";

export { PaymentWorker, type PaymentWorkerDeps } from "./service/payment-worker.js";

export {
  FacilitatorAdapter,
  createFacilitatorAdapter,
  toOfficialPayload,
  toOfficialRequirements,
  type FacilitatorTransport,
  type FacilitatorAdapterOptions,
} from "./x402/facilitator-adapter.js";

export {
  createOfficialOkxFacilitatorClient,
  hasOkxCredentials,
  type OfficialOkxFacilitatorClient,
  type OkxClientFactory,
} from "./x402/okx-facilitator-client.js";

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

export { jsonSafeForTransport, stringifyJsonSafe } from "./contracts/json-safe.js";
export {
  encodeUtf8ToBase64Url,
  decodeBase64UrlToUtf8,
  base64ToBase64Url,
} from "./contracts/base64url.js";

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
  type PaymentRequirementAccept,
  type PaymentIntentStatus,
  type ProtectedOperationType,
  type FacilitatorSettleStatusResult,
} from "./contracts/types.js";

export {
  fingerprintPaymentAuthorization,
  fingerprintRequestBody,
  fingerprintRequirement,
} from "./replay/fingerprint.js";

export { assertPaymentBindings } from "./verification/binding.js";

export {
  buildOfficialPaymentAuthorization,
  createEip1193BuyerSigner,
  createMockBuyerSigner,
  type BuyerSigner,
  type BuildAuthorizationInput,
  type Eip1193RequestProvider,
} from "./buyer/build-payment-authorization.js";
