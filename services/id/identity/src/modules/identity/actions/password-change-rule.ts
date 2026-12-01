/*
 * Change password (ACA-2771): the pure rules (no Encore, no storage; unit-tested directly). The
 * endpoint is password-change.ts.
 *
 * Threat model (HIGH): a stolen session sets a password it can then sign in with elsewhere (refused
 * without the current password, or, for an account that has none, without a fresh second step);
 * guessing the current password through a stolen session (counted per account); a weak or breached
 * new password (the one password rule, password-policy.ts, breach check included); other devices
 * left signed in after the change (signed out unless the person keeps them, on by default); a support
 * session, an API key or a job setting someone's password (refused); the new password in a log or an
 * event (never: the events and audit lines carry words and counts only).
 */

/** How the person proves it is them before the password changes. */
export type PasswordChangeRoute =
  /** The account has a password: the current one is typed and checked. */
  | "verify_current"
  /** The account has a password and none was typed: refused. */
  | "current_required"
  /** The account signs in without a password (passkey, link, code): a fresh second step instead. */
  | "step_up";

export function passwordChangeRoute(input: {
  hasPassword: boolean;
  currentPassword: string | null | undefined;
}): PasswordChangeRoute {
  if (!input.hasPassword) return "step_up";
  return typeof input.currentPassword === "string" && input.currentPassword.length > 0
    ? "verify_current"
    : "current_required";
}

/** "Sign out other devices" is on unless the person turned it off. */
export function signOutOthersOf(raw: boolean | null | undefined): boolean {
  return raw !== false;
}

/** The longest current password checked (Better Auth's own maximum guards the new one). */
export const CURRENT_PASSWORD_MAX = 256;
