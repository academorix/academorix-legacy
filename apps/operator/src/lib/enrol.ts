/*
 * Two-step verification enrolment on `ops.` (pure helpers). The identity endpoints are Better
 * Auth's own (`/auth/two-factor/*`, `/auth/passkey/*`): they need a session, not an academy, so an
 * operator with no academy can use them. The secret and the backup codes only ever live in
 * component state: never storage, a URL, a log or a query key.
 */

/**
 * The authenticator path: choose → (password, only for an account that has one) → scan → codes
 * → confirm. The first code is the LAST step: Better Auth turns two-step on with it and identity
 * upgrades this session in place (operator-sign-in.ts), so the gate opens the moment it is
 * accepted; the backup codes are saved before that, while nothing has changed yet.
 * The passkey path: choose → passkeyCodes (when the server issued backup codes with the passkey:
 * an account with no unused ones, or one enrolling after an approved recovery; ACA-2707) → passkey
 * (one assertion with the new passkey upgrades the session). The codes are saved before the
 * assertion, so the gate never opens without them.
 */
export type EnrolStep =
  | "choose"
  | "password"
  | "scan"
  | "codes"
  | "confirm"
  | "passkeyCodes"
  | "passkey"
  /** ACA-2764: the floor's new set of backup codes (both factors exist, none left). */
  | "moreCodes"
  /** ACA-2764: the proof is too old for an enrolment; confirm it's you, then carry on. */
  | "reconfirm";

/** After a passkey is registered: the backup codes first when the server issued any. */
export function afterPasskeyRegistered(codes: readonly string[]): EnrolStep {
  return codes.length > 0 ? "passkeyCodes" : "passkey";
}

/**
 * Where "Use an authenticator app" goes first: shared with the console (`twoFactorEnrolStart`
 * in `@academorix/identity`). An account with no password (an operator who signs in with a
 * passkey or the emailed code) starts at once; only one the server says HAS a password is asked.
 */
export { twoFactorEnrolStart as enrolStart } from "@academorix/identity";

/** A choice tile's state while one choice is busy: the busy tile shows it, the others wait. */
export function tileState<T extends string>(
  pending: T | null,
  id: T,
): { isPending: boolean; isDisabled: boolean } {
  return { isPending: pending === id, isDisabled: pending !== null && pending !== id };
}

export interface TotpSetup {
  /** The otpauth:// link (what the QR code encodes). */
  uri: string;
  /** The base32 secret, for typing by hand. */
  secret: string;
}

/** The base32 secret in an `otpauth://` link; null when the link is not one or has none. */
export function parseTotpUri(uri: string): TotpSetup | null {
  try {
    const url = new URL(uri);
    if (url.protocol !== "otpauth:") return null;
    const secret = url.searchParams.get("secret");
    return secret ? { uri, secret } : null;
  } catch {
    return null;
  }
}

/** `JBSW Y3DP …`: the key in groups of four, easier to read and type. */
export const groupSecret = (secret: string): string =>
  secret
    .replace(/\s+/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();

/** The text of the downloaded backup-codes file. */
export function backupCodesText(codes: readonly string[], date: Date): string {
  return `Academorix Ops backup codes\n${date.toISOString().slice(0, 10)}\n\n${codes.join("\n")}\n`;
}

/**
 * Whether a passkey can be made on this page: the browser has WebAuthn, and the page is a secure
 * context. (The server side is the relying-party id and the allowed origins, which cover `ops.`.)
 */
export function passkeysSupported(env: {
  hasWebAuthn: boolean;
  isSecureContext: boolean;
}): boolean {
  return env.hasWebAuthn && env.isSecureContext;
}

export type EnrolProblem =
  | "password"
  | "code"
  /** The account has a factor and this session proved none (identity's factor-bound guard). */
  | "second_factor"
  /** The session is too old to bind a new authenticator: sign in again. */
  | "fresh_sign_in"
  | "rate_limited"
  | "network"
  | "generic";

/** An identity error from the enrolment calls → which line to show. */
export function enrolProblem(code: string | undefined, status?: number): EnrolProblem {
  if (status === 0) return "network";
  if (code === "invalid_credentials") return "password";
  if (code === "invalid_code") return "code";
  if (code === "second_factor_required") return "second_factor";
  if (code === "unauthenticated") return "fresh_sign_in";
  if (code === "rate_limited") return "rate_limited";
  if (code === "network") return "network";
  return "generic";
}
