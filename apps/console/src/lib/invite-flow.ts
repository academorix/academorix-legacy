/*
 * A staff invite being accepted (`/invite/accept?token=…`). The token is kept in this browser
 * while the invitee signs in or creates an account (sign-in, sign-up, the verification link,
 * Google / Apple redirects), so every way back lands on the invite page instead of academy
 * sign-up or "use the app". It is a hint only: the server checks it and the account's email.
 * Cleared once accepted. Storage may be unavailable (private mode): then the `?invite=` on the
 * sign-up and verification URLs still carries it.
 */

const KEY = "academorix.console.invite";
/** The token's shape (`<tenant id>.<random>`); anything else is ignored. */
const TOKEN = /^[\w.~-]{8,200}$/;

export const invitePath = (token: string) => `/invite/accept?token=${encodeURIComponent(token)}`;

export function rememberInvite(token: string | null | undefined): void {
  if (!token || !TOKEN.test(token)) return;
  try {
    localStorage.setItem(KEY, token);
  } catch {
    // storage unavailable: the URL carries it
  }
}

export function pendingInvite(): string | null {
  try {
    const v = localStorage.getItem(KEY);
    return v && TOKEN.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function forgetInvite(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
