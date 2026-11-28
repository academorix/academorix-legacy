import { isIdentityError } from "./errors";

/*
 * Why a passkey ceremony failed, as the WebAuthn DOMException name the browser raised — so the
 * apps can say something more useful than "it didn't work" (spec 044, 4.3 / 6.1).
 *
 * Better Auth's passkey client wraps the browser error in SimpleWebAuthn's `WebAuthnError` and
 * keeps only its `code`; this maps the code (or a raw DOMException name in the message) back:
 *
 *   NotAllowedError     the prompt was dismissed, timed out, or no passkey matched
 *   AbortError          the ceremony was cancelled by the page
 *   SecurityError       the page's domain doesn't match the relying party id (a setup problem)
 *   InvalidStateError   this device already holds a passkey for the account
 *   NotSupportedError   no authenticator / algorithm the browser can use
 */

export type PasskeyErrorName =
  | "NotAllowedError"
  | "AbortError"
  | "SecurityError"
  | "InvalidStateError"
  | "NotSupportedError"
  | "UnknownError";

const BY_CODE: Record<string, PasskeyErrorName> = {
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

const NAMES: readonly PasskeyErrorName[] = [
  "NotAllowedError",
  "AbortError",
  "SecurityError",
  "InvalidStateError",
  "NotSupportedError",
];

/**
 * The person closed the prompt, cancelled it or let it time out (`NotAllowedError`, `AbortError`):
 * not an error to show (ui.md 5g.8, "A closed system prompt is not an error"). Every other name is a
 * real failure, said in plain words with no error name.
 */
export function isPasskeyCancel(name: PasskeyErrorName): boolean {
  return name === "NotAllowedError" || name === "AbortError";
}

/** The WebAuthn error name behind a failed passkey call (`UnknownError` when it can't tell). */
export function passkeyErrorName(e: unknown): PasskeyErrorName {
  const detail = isIdentityError(e) ? (e.detail ?? "") : "";
  const raw = e as { name?: unknown; message?: unknown } | null;
  const name = typeof raw?.name === "string" ? raw.name : "";
  const message = typeof raw?.message === "string" ? raw.message : "";
  if (BY_CODE[detail.toUpperCase()]) return BY_CODE[detail.toUpperCase()]!;
  return (
    NAMES.find((n) => name === n || message.includes(n) || detail.includes(n)) ?? "UnknownError"
  );
}
