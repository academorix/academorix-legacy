/*
 * Why a passkey ceremony failed, in plain words, for EVERY app (ACA-2765, ui.md "Lock screen
 * (console and Ops)"): Ops, the console, the realm pages, Oversight and the phone app read this one
 * map (here in the domain so the shared web parts, the apps and the server read the same lists;
 * `@academorix/identity` re-exports it), so the same failure says the same thing everywhere and is
 * reported the same way.
 *
 * Better Auth's passkey client wraps the browser error in SimpleWebAuthn's `WebAuthnError` and
 * keeps only its `code`; `passkeyErrorName` maps the code (or a raw DOMException name) back to the
 * WebAuthn name. The phone app's `react-native-passkey` rejects with its own codes;
 * `nativePasskeyErrorName` renames them first. Then:
 *
 *   NotAllowedError, AbortError, TimeoutError   closed, cancelled or timed out (not an error)
 *   SecurityError                                the address is not on the passkey's relying party
 *   InvalidStateError                            adding: this device already holds one for you;
 *                                                signing in: no matching credential here
 *   NotSupportedError                            no authenticator the browser or device can use
 *   NotFoundError                                no matching credential on this device
 *   anything else                                a generic line
 *
 * Only the NAME ever leaves the page (`passkeyFailureReport`): never the message, a credential id,
 * an email, an origin or anything about the person. The server reads the same lists back
 * (services/id/identity/src/modules/identity/actions/passkey-client-report.ts): a name not on them is "UnknownError".
 */

export const PASSKEY_ERROR_NAMES = [
  "NotAllowedError",
  "AbortError",
  "TimeoutError",
  "SecurityError",
  "InvalidStateError",
  "NotSupportedError",
  "NotFoundError",
  "ConstraintError",
  "UnknownError",
] as const;

export type PasskeyErrorName = (typeof PASSKEY_ERROR_NAMES)[number];

const BY_CODE: Readonly<Record<string, PasskeyErrorName>> = {
  AUTH_CANCELLED: "NotAllowedError",
  ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY: "NotAllowedError",
  ERROR_CEREMONY_ABORTED: "AbortError",
  ERROR_INVALID_DOMAIN: "SecurityError",
  ERROR_INVALID_RP_ID: "SecurityError",
  ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED: "InvalidStateError",
  ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT: "NotSupportedError",
  ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT: "NotSupportedError",
  ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG: "NotSupportedError",
};

/**
 * `react-native-passkey` (3.x) codes, iOS and Android, as the WebAuthn names: the app explains and
 * reports a failure exactly as a browser does. `RequestFailed` is ambiguous (Android folds an RP
 * mismatch and bad data into it), so it reads as the generic line.
 */
const BY_NATIVE_CODE: Readonly<Record<string, PasskeyErrorName>> = {
  UserCancelled: "NotAllowedError",
  TimedOut: "TimeoutError",
  Interrupted: "AbortError",
  NotSupported: "NotSupportedError",
  NoCreateOption: "NotSupportedError",
  NotConfigured: "NotSupportedError",
  BadConfiguration: "SecurityError",
  NoCredentials: "NotFoundError",
  CredentialAlreadyExists: "InvalidStateError",
};

const field = (e: unknown, key: string): string => {
  if (e === null || typeof e !== "object") return "";
  const v: unknown = Reflect.get(e, key);
  return typeof v === "string" ? v : "";
};

/** A `react-native-passkey` rejection (`{ error: "UserCancelled", … }`) as the WebAuthn name. */
export function nativePasskeyErrorName(e: unknown): PasskeyErrorName {
  const code = field(e, "error");
  return Object.hasOwn(BY_NATIVE_CODE, code)
    ? (BY_NATIVE_CODE[code] ?? "UnknownError")
    : "UnknownError";
}

/**
 * The person closed the prompt, cancelled it or let it time out (`NotAllowedError`, `AbortError`,
 * `TimeoutError`): not an error to show (ui.md 5g.8, "A closed system prompt is not an error").
 * Every other name is a real failure, said in plain words with no error name.
 */
export function isPasskeyCancel(name: PasskeyErrorName): boolean {
  return name === "NotAllowedError" || name === "AbortError" || name === "TimeoutError";
}

/** The WebAuthn error name behind a failed passkey call (`UnknownError` when it can't tell). */
export function passkeyErrorName(e: unknown): PasskeyErrorName {
  // An `IdentityError` carries Better Auth's code in `detail`; a DOMException carries its name.
  const detail = field(e, "detail");
  const byCode = detail.toUpperCase();
  if (Object.hasOwn(BY_CODE, byCode)) return BY_CODE[byCode] ?? "UnknownError";
  const name = field(e, "name");
  const message = field(e, "message");
  return (
    PASSKEY_ERROR_NAMES.find(
      (n) => n !== "UnknownError" && (name === n || message.includes(n) || detail.includes(n)),
    ) ?? "UnknownError"
  );
}

/** Which ceremony failed: a sign-in, a step-up on the session (lock, "Confirm it's you"), adding one. */
export type PasskeyCeremony = "sign_in" | "step_up" | "register";
export const PASSKEY_CEREMONIES: readonly PasskeyCeremony[] = ["sign_in", "step_up", "register"];

/** The line a failure shows (ui.md "Lock screen (console and Ops)"). */
export type PasskeyFailureLine =
  | "not_used"
  | "other_address"
  | "already_here"
  | "not_supported"
  | "none_here"
  | "failed";

/** The line for an error name in a ceremony. */
export function passkeyFailureLine(
  name: PasskeyErrorName,
  ceremony: PasskeyCeremony,
): PasskeyFailureLine {
  if (isPasskeyCancel(name)) return "not_used";
  switch (name) {
    case "SecurityError":
      return "other_address";
    case "InvalidStateError":
      // Adding: the authenticator already holds a credential for this account. Signing in:
      // nothing on this device matched the account's passkeys.
      return ceremony === "register" ? "already_here" : "none_here";
    case "NotFoundError":
      return "none_here";
    case "NotSupportedError":
      return "not_supported";
    default:
      return "failed";
  }
}

/** Where the words are read: a browser page, or the phone app ("This device …"). */
export type PasskeySurface = "browser" | "app";

/** Every catalog key the map can answer (`@academorix/i18n`, all 15 languages). */
export const PASSKEY_FAILURE_COPY_KEYS = [
  "passkey.failure.notUsed",
  "passkey.failure.notUsedOther",
  "passkey.failure.otherAddress",
  "passkey.failure.alreadyHere",
  "passkey.failure.notSupported",
  "passkey.failure.notSupportedOther",
  "passkey.failure.notSupportedDevice",
  "passkey.failure.notSupportedDeviceOther",
  "passkey.failure.noneHere",
  "passkey.failure.failed",
  "passkey.failure.failedOther",
] as const;

export type PasskeyFailureCopyKey = (typeof PASSKEY_FAILURE_COPY_KEYS)[number];

/**
 * The words for a line. `otherWay`: the account has another way here (`canUseCode` on the lock
 * screen and every step-up; the emailed code on a sign-in page). Without one no line says "use
 * another way" (ACA-2765).
 */
export function passkeyFailureCopyKey(
  line: PasskeyFailureLine,
  opts: { otherWay: boolean; surface?: PasskeySurface },
): PasskeyFailureCopyKey {
  const other = opts.otherWay;
  switch (line) {
    case "not_used":
      return other ? "passkey.failure.notUsedOther" : "passkey.failure.notUsed";
    case "other_address":
      return "passkey.failure.otherAddress";
    case "already_here":
      return "passkey.failure.alreadyHere";
    case "none_here":
      return "passkey.failure.noneHere";
    case "not_supported":
      if (opts.surface === "app")
        return other
          ? "passkey.failure.notSupportedDeviceOther"
          : "passkey.failure.notSupportedDevice";
      return other ? "passkey.failure.notSupportedOther" : "passkey.failure.notSupported";
    default:
      return other ? "passkey.failure.failedOther" : "passkey.failure.failed";
  }
}

/**
 * How the line is announced: a cancel is the quiet muted line (`role="status"`), every other
 * failure the danger line read at once (`role="alert"`).
 */
export function passkeyFailureRole(line: PasskeyFailureLine): "status" | "alert" {
  return line === "not_used" ? "status" : "alert";
}

/** The app that saw the failure (value-free: one of ours, never a host the page chose). */
export type PasskeyApp = "console" | "ops" | "realm" | "oversight" | "mobile" | "desktop";
export const PASSKEY_APPS: readonly PasskeyApp[] = [
  "console",
  "ops",
  "realm",
  "oversight",
  "mobile",
  "desktop",
];

/**
 * What a failure reports (`POST /identity/passkey/client-failed` and the Sentry breadcrumb): the
 * ceremony, the error name and the app. Nothing else: no message, credential id, email or origin.
 */
export interface PasskeyFailureReport {
  ceremony: PasskeyCeremony;
  name: PasskeyErrorName;
  app: PasskeyApp;
}

export function passkeyFailureReport(
  name: PasskeyErrorName,
  ceremony: PasskeyCeremony,
  app: PasskeyApp,
): PasskeyFailureReport {
  return { ceremony, name, app };
}

/** One failure, read once: its name, its line, its words and how it is announced. */
export interface PasskeyFailure {
  name: PasskeyErrorName;
  line: PasskeyFailureLine;
  copyKey: PasskeyFailureCopyKey;
  role: "status" | "alert";
  /** A cancel: the person moved on; nothing turns red. */
  cancelled: boolean;
}

export function passkeyFailure(
  e: unknown,
  opts: { ceremony: PasskeyCeremony; otherWay: boolean; surface?: PasskeySurface },
): PasskeyFailure {
  const name = passkeyErrorName(e);
  const line = passkeyFailureLine(name, opts.ceremony);
  return {
    name,
    line,
    copyKey: passkeyFailureCopyKey(line, opts),
    role: passkeyFailureRole(line),
    cancelled: line === "not_used",
  };
}

/** The Sentry breadcrumb for a report: the same three facts, category `passkey`, nothing else. */
export interface PasskeyBreadcrumb {
  category: "passkey";
  level: "info";
  message: "passkey.client_failed";
  data: { ceremony: PasskeyCeremony; name: PasskeyErrorName; app: PasskeyApp };
}

export function passkeyBreadcrumb(r: PasskeyFailureReport): PasskeyBreadcrumb {
  return {
    category: "passkey",
    level: "info",
    message: "passkey.client_failed",
    data: { ceremony: r.ceremony, name: r.name, app: r.app },
  };
}
