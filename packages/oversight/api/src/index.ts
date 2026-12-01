export * from "./contracts/index";
export {
  DRAWN_CHARACTER_COUNT,
  DRAWN_CHARACTER_KEYS,
  characterIndex,
  personSeed,
  type DrawnCharacterKey,
} from "./core/people";
export {
  ApiError,
  apiErrorFromWire,
  errorToWire,
  authStepFromError,
  CancelledError,
  isApiError,
  isCancelled,
  isNetworkError,
  isNotAvailable,
  isReauthRequired,
  isRetryableError,
  isSsoReauthRequired,
  isUnauthenticated,
  reauthPurpose,
  sessionEndReason,
  ssoReauthProvider,
  NetworkError,
  networkError,
  NotAvailableError,
  type ApiErrorCode,
  type ApiFieldError,
  type WireErrorBody,
  type WireDetails,
  type WireFailure,
  type WireFieldEntry,
  type WireHeaders,
} from "./core/errors";
export { toMinorUnits } from "./core/money";
export {
  FAMILY_DEFAULT_CODES,
  OVERSIGHT_PROPOSED_CODES,
  OVERSIGHT_REASON_CODES,
  OVERSIGHT_REASONS,
  PLATFORM_REASON_CODES,
  reasonCode,
  reasonOfCode,
} from "./core/reason-codes";
export { GENERIC_SPORT, isSportKey, NAMED_SPORT_KEYS, SPORT_KEYS } from "./core/sports";
export { isPendingApproval } from "./core/approvals";
export {
  reachSelectionOf,
  reachSelectionProblem,
  reachWireOf,
  sameReachSelection,
} from "./core/reach-selection";
export { createIntentKey, newIdempotencyKey, type IntentKey } from "./core/idempotency";
export { sha256Hex, sha256OfBlob } from "./core/sha256";
export {
  defaultTransport,
  fetchDownload,
  receivedOf,
  uploadBytes,
  type ObjectRequest,
  type ObjectResponse,
  type ObjectTransport,
  type UploadBytesOptions,
  type UploadProgress,
} from "./core/transfer";
export { composeOversightApi, readOversightSwitches, type OversightSwitches } from "./core/compose";
// ACA-2765: the one shared map of passkey failures (lives in @academorix/domain), for Oversight's
// device proof and passkey step-up, so a failure reads and reports as in every other app.
export {
  isPasskeyCancel,
  passkeyBreadcrumb,
  passkeyErrorName,
  passkeyFailure,
  passkeyFailureReport,
  type PasskeyErrorName,
  type PasskeyFailure,
  type PasskeyFailureCopyKey,
  type PasskeyFailureReport,
} from "@academorix/domain";
