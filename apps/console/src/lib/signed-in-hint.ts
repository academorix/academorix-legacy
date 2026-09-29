/*
 * The signed-in HINT cookie, `amx_signed_in=1`. The landing (academorix.com) reads it to swap
 * "Sign in" for "Open console"; it grants nothing and contains nothing secret — the session
 * itself is Better Auth's HttpOnly cookie on the API origin (or the fixture token). Set by JS
 * (so not HttpOnly) when the console session becomes ready — after sign-in and after sign-up —
 * and cleared on sign-out and when the session expires.
 *
 *   SameSite=Lax · Path=/ · Max-Age 30 days (the Better Auth session) · Secure on https ·
 *   Domain from VITE_COOKIE_DOMAIN (".academorix.com" in production; unset → host-only)
 */

export const SIGNED_IN_HINT_COOKIE = "amx_signed_in";
/** 30 days — the Better Auth session's lifetime. */
export const SIGNED_IN_HINT_MAX_AGE = 2_592_000;

export interface HintCookieOptions {
  /** true → set the hint; false → an expired cookie that deletes it. */
  signedIn: boolean;
  /** `.academorix.com` in production; empty/undefined → a host-only cookie. */
  domain?: string | null;
  /** `https:` adds `Secure`. */
  protocol: string;
}

/** The `document.cookie` string that sets (or clears) the hint. Pure — unit-testable. */
export function hintCookie({ signedIn, domain, protocol }: HintCookieOptions): string {
  const parts = [
    `${SIGNED_IN_HINT_COOKIE}=${signedIn ? "1" : ""}`,
    "Path=/",
    `Max-Age=${signedIn ? SIGNED_IN_HINT_MAX_AGE : 0}`,
    "SameSite=Lax",
  ];
  const d = domain?.trim();
  // Only a plain host name (".academorix.com") — never anything that could inject attributes.
  if (d && /^\.?[a-z0-9.-]+$/i.test(d)) parts.push(`Domain=${d}`);
  if (protocol === "https:") parts.push("Secure");
  return parts.join("; ");
}

function write(signedIn: boolean) {
  try {
    document.cookie = hintCookie({
      signedIn,
      domain: import.meta.env.VITE_COOKIE_DOMAIN as string | undefined,
      protocol: window.location.protocol,
    });
  } catch {
    /* cookies blocked — the landing just keeps showing "Sign in" */
  }
}

/** The console session is ready (signed in or just signed up). */
export const setSignedInHint = () => write(true);
/** Signed out, or the session expired. */
export const clearSignedInHint = () => write(false);
