/*
 * A staff invite being accepted (`/invite/accept?token=…`). The token is a bearer secret, so it
 * lives in this tab's sessionStorage only (never localStorage, #17) while the invitee signs in or
 * creates an account (sign-in, sign-up, Google / Apple redirects), so every way back lands on the
 * invite page instead of academy sign-up or "use the app". It is a hint only: the server checks
 * it and the account's email. Cleared as soon as the invite is accepted or refused. A new tab
 * (the verification link) or unavailable storage falls back to the `?invite=` on the sign-up and
 * verification URLs.
 */

const KEY = "academorix.console.invite";
/** The token's shape (`<tenant id>.<random>`); anything else is ignored. */
const TOKEN = /^[\w.~-]{8,200}$/;

export const invitePath = (token: string) => `/invite/accept?token=${encodeURIComponent(token)}`;

export function rememberInvite(token: string | null | undefined): void {
  if (!token || !TOKEN.test(token)) return;
  try {
    localStorage.removeItem(KEY); // older builds kept it here
    sessionStorage.setItem(KEY, token);
  } catch {
    // storage unavailable: the URL carries it
  }
}

export function pendingInvite(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return v && TOKEN.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function forgetInvite(): void {
  try {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
