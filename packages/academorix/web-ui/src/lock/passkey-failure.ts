/*
 * A failed passkey ceremony in plain words (ACA-2707), pure so it is tested on its own. The
 * browser ends a WebAuthn `get()` with a DOMException; its NAME is all the page uses and all it
 * reports to the server's sign-in trail (`POST /identity/me/step-up/passkey/failed`): never the
 * message, a credential id, an origin or anything about the person.
 *
 *   NotAllowedError, AbortError, TimeoutError   closed, cancelled or timed out: "Try again"
 *   SecurityError                                the page's address is not on the passkey's relying
 *                                                party (an RP ID mismatch): "This passkey belongs to
 *                                                another Academorix address"
 *   InvalidStateError, NotFoundError             no matching credential on this device (the server's
 *                                                allowCredentials matched nothing we could detect):
 *                                                "No passkey for this address on this device"
 *   anything else                                a generic line, with "Use another way"
 *
 * The list of names is the server's (`PASSKEY_CLIENT_ERRORS` in
 * services/platform/identity/session-lock-rule.ts); a name not on it is reported as "other".
 */

export const PASSKEY_FAILURE_CODES = [
  "NotAllowedError",
  "AbortError",
  "TimeoutError",
  "SecurityError",
  "InvalidStateError",
  "NotSupportedError",
  "NotFoundError",
  "ConstraintError",
  "UnknownError",
  "other",
] as const;

export type PasskeyFailureCode = (typeof PASSKEY_FAILURE_CODES)[number];

/** What the person reads. `not_used` is the quiet line; the others are one plain danger line. */
export type PasskeyFailureKind = "not_used" | "other_address" | "none_here" | "failed";

/** The browser error's name, read strictly against the list (anything else is "other"). */
export function passkeyFailureCode(e: unknown): PasskeyFailureCode {
  if (e === null || typeof e !== "object") return "other";
  const name: unknown = Reflect.get(e, "name");
  return PASSKEY_FAILURE_CODES.find((c) => c !== "other" && c === name) ?? "other";
}

/** The line a failure shows. */
export function passkeyFailureKind(code: PasskeyFailureCode): PasskeyFailureKind {
  switch (code) {
    case "NotAllowedError":
    case "AbortError":
    case "TimeoutError":
      return "not_used";
    case "SecurityError":
      return "other_address";
    case "InvalidStateError":
    case "NotFoundError":
      return "none_here";
    default:
      return "failed";
  }
}
