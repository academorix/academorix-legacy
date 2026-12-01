/*
 * "Sign-in and security" (/me/security, board Account): the pure parts of the password card and the
 * personal sign-in history (ACA-2771), tested without React.
 *
 *   passwordErrorField   a refused password change → the field it belongs to and its catalogue key
 *   historyPlace         an ISO country code → its name in the reader's language (null when unknown)
 *   historyMethodKey     a sign-in method word → its catalogue key
 *   historyOutcome       a row's outcome → the chip it shows (none for a sign-in that went through)
 */

export type PasswordFormField = "current" | "new";

const CURRENT_CODES = new Set(["identity_wrong_password", "identity_current_password_required"]);
const NEW_CODES = new Set([
  "identity_new_password_required",
  "identity_password_too_short",
  "identity_password_too_long",
  "identity_password_too_common",
  "identity_password_breached",
]);

/**
 * The field a refused change belongs to, and the catalogue key that says why (`error.code.<code>`);
 * null for any other refusal (the caller shows it as a toast).
 */
export function passwordErrorField(
  code: string | null,
): { field: PasswordFormField; key: string } | null {
  if (!code) return null;
  if (CURRENT_CODES.has(code)) return { field: "current", key: `error.code.${code}` };
  if (NEW_CODES.has(code)) return { field: "new", key: `error.code.${code}` };
  return null;
}

/** A country's name in `locale` from its ISO 3166 code; null for none, an unknown or a malformed one. */
export function historyPlace(country: string | null | undefined, locale: string): string | null {
  if (!country || !/^[A-Z]{2}$/.test(country)) return null;
  try {
    const name = new Intl.DisplayNames([locale, "en"], { type: "region", fallback: "none" }).of(
      country,
    );
    return name && name !== country ? name : null;
  } catch {
    return null;
  }
}

const METHODS = new Set([
  "password",
  "passkey",
  "email_link",
  "email_code",
  "google",
  "apple",
  "uae_pass",
  "sso",
]);

/** The catalogue key of a sign-in method (`other` for none or an unknown word). */
export function historyMethodKey(method: string | null | undefined): string {
  return `auth.security.history.method.${method && METHODS.has(method) ? method : "other"}`;
}

export type HistoryOutcome = "succeeded" | "password_failed" | "locked";

/** The chip a row shows: a wrong password (warning), password sign-in paused (danger), else none. */
export function historyOutcome(
  outcome: HistoryOutcome | null | undefined,
): { tone: "warning" | "danger"; key: string } | null {
  if (outcome === "password_failed")
    return { tone: "warning", key: "auth.security.history.outcome.password_failed" };
  if (outcome === "locked") return { tone: "danger", key: "auth.security.history.outcome.locked" };
  return null;
}
