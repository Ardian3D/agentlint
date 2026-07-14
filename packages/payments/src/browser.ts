/**
 * Browser-safe public surface for apps/web.
 * Must NOT import database, config env loaders, or facilitator server code.
 * Only buyer authorization helpers + pure types/headers/constants.
 */

export {
  buildOfficialPaymentAuthorization,
  createEip1193BuyerSigner,
  createMockBuyerSigner,
  buildSignTypedDataV4ParamsJson,
  type BuyerSigner,
  type BuildAuthorizationInput,
  type Eip1193RequestProvider,
} from "./buyer/build-payment-authorization.js";

export {
  encodePaymentSignatureHeader,
  decodePaymentSignatureHeader,
  PAYMENT_SIGNATURE_HEADER,
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
} from "./contracts/headers.js";

export { jsonSafeForTransport, stringifyJsonSafe } from "./contracts/json-safe.js";

export {
  encodeUtf8ToBase64Url,
  decodeBase64UrlToUtf8,
  base64ToBase64Url,
} from "./contracts/base64url.js";

export {
  X402_PROTOCOL_VERSION,
  X402_SCHEME_EXACT,
  type PaymentRequirementAccept,
  type PaymentPayloadV2,
  type PaymentRequiredBody,
} from "./contracts/types.js";

export {
  XLAYER_TESTNET_CAIP2,
  XLAYER_TESTNET_CHAIN_ID,
  XLAYER_TESTNET_USDT0_ADDRESS,
  XLAYER_TESTNET_USDT0_DECIMALS,
  XLAYER_TESTNET_USDT0_EIP712_NAME,
  XLAYER_TESTNET_USDT0_EIP712_VERSION,
} from "./config/x402-config.js";
