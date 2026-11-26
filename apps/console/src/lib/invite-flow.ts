import type { BootstrapConfig, Cached } from "@academorix/api";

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

/**
 * The pages an invitee passes through between the invite page and accepting it: signing in
 * (and the email-link page, which is `/sign-in` too), creating the account, recovering the
 * password. ACA-2145: they keep the inviting academy's brand instead of turning Academorix.
 */
const INVITE_JOURNEY = new Set(["/sign-in", "/sign-up", "/forgot-password", "/reset-password"]);

/** The invite token in a sign-in `next` (`/invite/accept?token=…`), or null. */
function tokenInNext(next: string | null): string | null {
  if (!next?.startsWith("/invite/accept?")) return null;
  return new URLSearchParams(next.slice("/invite/accept?".length)).get("token");
}

/**
 * The invite token to brand this page with, or null (ACA-2145). Branding only: the bootstrap
 * sends it to the server, which answers the academy of a pending, unexpired invite and null for
 * anything else. The token never picks a tenant; accepting does, on the server.
 *
 *   - the invite page: its own `?token=`;
 *   - the pages of the invite journey: the sign-in `next` back to the invite, sign-up's
 *     `?invite=`, else this tab's pending invite (`rememberInvite`). Not on an academy host:
 *     that host's own brand stands there.
 */
export function inviteBrandToken(
  location: { pathname: string; search: string },
  pending: string | null,
  academyHost: boolean,
): string | null {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(location.search);
  const valid = (v: string | null) => (v && TOKEN.test(v) ? v : null);
  if (path === "/invite/accept") return valid(params.get("token"));
  if (!INVITE_JOURNEY.has(path) || academyHost) return null;
  return valid(tokenInNext(params.get("next"))) ?? valid(params.get("invite")) ?? valid(pending);
}

/**
 * ACA-2145: the stored Bootstrap Config answered some other request's hint (a sign-in page with
 * none, another invite), so its academy is never this invite's. Seeding the invite's query with
 * it named no academy ("You're invited to an academy") and painted Academorix colours for a
 * minute. Under an invite hint the cache seeds everything but the academy, already stale, so the
 * query asks the server at once; and an invite's academy is never stored for the next page.
 */
export function bootstrapSeed(
  cached: Cached<BootstrapConfig> | null,
  invite: boolean,
): Cached<BootstrapConfig> | null {
  if (!cached || !invite) return cached;
  return { payload: { ...cached.payload, academy: null }, storedAt: 0 };
}
