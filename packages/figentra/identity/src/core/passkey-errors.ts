/*
 * Why a passkey ceremony failed: the one shared map (ACA-2765) lives in `@academorix/domain`
 * (packages/academorix/domain/src/core/site/passkey-failure.ts) so the shared web parts, every app and the
 * server read the same lists. Re-exported here, where the apps have always read it.
 */
import { passkeyErrorName } from "@academorix/domain";

import { isIdentityError } from "./errors";

export {
  isPasskeyCancel,
  nativePasskeyErrorName,
  PASSKEY_APPS,
  PASSKEY_CEREMONIES,
  PASSKEY_ERROR_NAMES,
  PASSKEY_FAILURE_COPY_KEYS,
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
  type PasskeySurface,
} from "@academorix/domain";

/**
 * Whether a failed passkey call failed in the ceremony itself (the browser's or the platform's
 * sheet), not on the server or the network (ACA-2765): only these are explained by the shared map
 * and reported. A server or network answer arrives as an `IdentityError` with no WebAuthn name.
 */
export function isPasskeyCeremonyFailure(e: unknown): boolean {
  return !isIdentityError(e) || passkeyErrorName(e) !== "UnknownError";
}
