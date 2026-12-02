import { isApiError } from "../errors";

/*
 * The Impersonation Session of a product app (spec 046, criteria 3.1, 3.2, 3.6). An operator enters a
 * grant from /operator; the server answers with a bearer credential for the impersonated
 * member. It lives in sessionStorage only (this tab, never localStorage, never logged), and
 * the web client (`createWebHttpClient`, ./web.ts) reads it on load: while it is present the API client
 * sends it as the bearer instead of the operator's cookie, so the app renders as the member. Entering and
 * leaving reload the page, so no cached data of one identity is ever shown as the other.
 *
 * Moved from the console's `lib/support-session.ts` (ACA-2653 R1): the console and the Venue app read the
 * same key, so a support session entered in one tab holds for both of them on the same host.
 */

const TOKEN_KEY = "academorix.support.token";
const ENDED_KEY = "academorix.support.ended";

/** The server's refusal once a session was revoked or expired (criterion 2.5). */
const SESSION_ENDED = /support access ended/i;
/** The refusal of a financial endpoint under support access (criterion 3.7). */
const FINANCIAL = /under support access|during a support session/i;

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readSupportToken(): string | null {
  try {
    return session()?.getItem(TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

export function dropSupportToken(): void {
  try {
    session()?.removeItem(TOKEN_KEY);
  } catch {
    /* storage blocked — nothing was stored */
  }
}

/** True when this tab loaded with an impersonation credential (the API client uses it). */
export const SUPPORT_SESSION_AT_LOAD: boolean =
  typeof window !== "undefined" && readSupportToken() !== null;

/** Keep the entered session's credential and reload as the member. */
export function beginSupportSession(token: string): void {
  try {
    session()?.setItem(TOKEN_KEY, token);
  } catch {
    return; // storage blocked: entering can't work in this tab — stay on the operator page
  }
  window.location.assign("/");
}

/** Drop the credential and go back to the operator console (`ended`: show "it has ended"). */
export function endSupportSession(opts: { ended: boolean }): void {
  dropSupportToken();
  if (opts.ended)
    try {
      session()?.setItem(ENDED_KEY, "1");
    } catch {
      /* the notice is a courtesy */
    }
  window.location.assign("/operator");
}

/** Read-once: did the last session end server-side (revoked / expired)? */
export function takeSupportEndedNotice(): boolean {
  try {
    const s = session();
    const hit = s?.getItem(ENDED_KEY) === "1";
    if (hit) s?.removeItem(ENDED_KEY);
    return hit;
  } catch {
    return false;
  }
}

/** `{ code, message }` of an ApiError from a hook, or of Refine's mapped HttpError. */
function codeAndMessage(e: unknown): { code: string; message: string } | null {
  if (isApiError(e)) return { code: e.code, message: e.message };
  if (typeof e !== "object" || e === null) return null;
  const code = "code" in e ? e.code : undefined;
  const message = "message" in e ? e.message : undefined;
  return typeof code === "string" && typeof message === "string" ? { code, message } : null;
}

export function isSupportEndedError(e: unknown): boolean {
  const c = codeAndMessage(e);
  return c !== null && c.code === "unauthenticated" && SESSION_ENDED.test(c.message);
}

export function isSupportFinancialError(e: unknown): boolean {
  const c = codeAndMessage(e);
  return c !== null && c.code === "failed_precondition" && FINANCIAL.test(c.message);
}
