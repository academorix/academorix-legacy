import {
  isIdentityError,
  isPasskeyCancel,
  isPasskeyCeremonyFailure,
  passkeyErrorName,
  passkeyFailure,
  type PasskeyCeremony,
} from "@academorix/identity";

import type { AcademorixMessageKey } from "../types/message.type";

/*
 * One place that turns a sign-in failure into the line shown under the form (keys in the
 * catalog, so every language words it). `null` = say nothing: the person cancelled a sheet.
 * Unknown accounts and wrong passwords read the same ("invalid_credentials"), so the screen never
 * says whether an address has an account.
 */

export type AuthMethodTried = "lookup" | "password" | "passkey" | "magic_link" | "phone" | "social";

/**
 * The person closed, cancelled or let time out the passkey sheet (or no passkey for this app is on
 * the device): not an error (ui.md 5g.8), read through the console's shared `isPasskeyCancel`.
 */
export function passkeyCancelled(e: unknown): boolean {
  return isIdentityError(e, "cancelled") || isPasskeyCancel(passkeyErrorName(e));
}

/**
 * The ONE neutral line a cancelled "Sign in with a passkey" leaves (muted, never red, no error name);
 * `null` for anything else. Sign-in goes back to the email field (the address kept) and shows it
 * there.
 */
export function signInNotice(e: unknown, method: AuthMethodTried): AcademorixMessageKey | null {
  return method === "passkey" && passkeyCancelled(e) ? "auth.signIn.passkeyNotUsed" : null;
}

export function authErrorKey(
  e: unknown,
  method: AuthMethodTried,
  ceremony: PasskeyCeremony = "sign_in",
): AcademorixMessageKey | null {
  if (isIdentityError(e, "cancelled")) return null;
  if (method === "passkey") {
    if (isIdentityError(e, "method_unavailable")) return "mobile.security.passkeyNotConfigured";
    if (isIdentityError(e, "unauthenticated") || isIdentityError(e, "invalid_credentials"))
      return "mobile.auth.error.passkey";
    // The one shared map (ACA-2765): dismissed or timed out says nothing here (sign-in has its
    // neutral line); every other failure is its plain line. Signing in has other ways (the email
    // link, a password); adding a passkey has none to offer.
    const failure = passkeyFailure(e, {
      ceremony,
      otherWay: ceremony === "sign_in",
      surface: "app",
    });
    if (failure.cancelled) return null;
    // A server or network answer keeps its own words below.
    if (isPasskeyCeremonyFailure(e)) return failure.copyKey;
  }
  if (isIdentityError(e, "console_only")) return "mobile.auth.error.consoleOnly";
  if (isIdentityError(e, "rate_limited")) return "mobile.auth.error.rateLimited";
  if (isIdentityError(e, "network")) return "mobile.auth.error.network";
  if (isIdentityError(e, "link_expired")) return "mobile.auth.error.linkExpired";
  if (isIdentityError(e, "method_unavailable")) return "mobile.auth.error.methodUnavailable";
  if (isIdentityError(e, "invalid_credentials"))
    return method === "social"
      ? "mobile.auth.error.socialNoAccount"
      : "mobile.auth.error.credentials";
  if (method === "lookup" && isIdentityError(e) && e.detail === "invalid_argument")
    return "mobile.auth.error.email";
  return "mobile.auth.error.generic";
}

/** A plausible address (the server re-checks). */
export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
