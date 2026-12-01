/*
 * The one shared map of passkey failures (ACA-2765, ui.md "Lock screen (console and Ops)"), lives
 * in `@academorix/domain`; re-exported here for the shared web parts that talk to the server through
 * this package (`@academorix/web-ui/lock`), so they read the same lists the server reads back.
 */
export {
  isPasskeyCancel,
  PASSKEY_APPS,
  PASSKEY_CEREMONIES,
  PASSKEY_ERROR_NAMES,
  passkeyBreadcrumb,
  passkeyErrorName,
  passkeyFailure,
  passkeyFailureCopyKey,
  passkeyFailureLine,
  passkeyFailureReport,
  passkeyFailureRole,
  type PasskeyApp,
  type PasskeyBreadcrumb,
  type PasskeyCeremony,
  type PasskeyErrorName,
  type PasskeyFailure,
  type PasskeyFailureCopyKey,
  type PasskeyFailureLine,
  type PasskeyFailureReport,
} from "@academorix/domain";
