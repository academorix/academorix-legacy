import { cleanHostname } from "@academorix/domain";

/*
 * The Oversight invitation page of the sign-in host (ACA-2998 F22; spec 11.2 of the Oversight API):
 * where the emailed invitation (`/authority-invite#token=…`) and the Oversight Worker's hand-off
 * (`/authority-invitation?return=<host>#token=…`) land. The rules are here as pure functions so their
 * order is tested without React (authority-invite.test.ts); the page is routes/authority-invite.tsx.
 *
 *   no token / a malformed one   "invalid": nothing is sent
 *   the lookup (public)          "expired", "used" or "unknown" say so with their own words and who to
 *                                ask; none offers to guess a token. "failed" is a lookup that could
 *                                not be asked (offline): Try again
 *   open, signed out             "sign_in": what the invitation is for, then the normal sign-in, which
 *                                comes back to this bare page (the token is held, never in `next`)
 *   open, signed in              "ask": Accept invitation (`POST /authority/invitations/accept`, the
 *                                token in the body). Nothing is sent until the button is pressed, so a
 *                                link opened by a mail scanner never burns an invitation
 *   accepted                     "done": the browser goes on to the authority's own address
 *                                (`https://<return>/auth/start`) only when the server knows that
 *                                address as an authority's host; never a raw `return` hint
 *   refused                      "unusable": the server's one answer for a wrong account, an expired,
 *                                used or unknown invitation
 *
 * The token is a credential: it is taken out of the fragment at boot (link-credentials.ts), held for
 * this page, sent in a request body and never kept in the address, `next` or a log (ACA-2952).
 */

/** The emailed link's page (the invitation e-mail, identity `authPage("/authority-invite#token=…")`). */
export const AUTHORITY_INVITE_PATH = "/authority-invite";
/** The Oversight Worker's hand-off page (`POST /auth/invitation`, then `?return=<host>#token=…`). */
export const AUTHORITY_INVITATION_PATH = "/authority-invitation";

/** Whether a path is one of this feature's pages (lower case, trailing slash ignored). */
export function isAuthorityInvitePath(pathname: string): boolean {
  const clean = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  return clean === AUTHORITY_INVITE_PATH || clean === AUTHORITY_INVITATION_PATH;
}

/** An invitation token's shape (32 random bytes, base64url; a little room either side). */
const TOKEN_SHAPE = /^[\w-]{16,256}$/;

/** The token from the page's query (held credentials put it back, link-credentials.ts), or null. */
export function authorityInviteTokenFrom(search: string): string | null {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const token = q.get("token")?.trim() ?? "";
  return TOKEN_SHAPE.test(token) ? token : null;
}

/** The authority host the Worker's hand-off asked to return to, as a clean host name, or null. */
export function authorityInviteReturnFrom(search: string): string | null {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return cleanHostname(q.get("return"));
}

/**
 * A post-sign-in destination: this page, bare (the emailed form) or with only the hand-off's
 * `return` host (ACA-2952: never the token, which the page holds). Used by `safeNext`.
 */
export const AUTHORITY_INVITE_NEXT =
  /^\/authority-invite$|^\/authority-invitation(?:\?return=[a-z0-9.-]{1,253})?$/;

/** The page's own address for sign-in's `next`: its bare path, plus the `return` host when it has one. */
export function authorityInviteNext(pathname: string, returnHost: string | null): string {
  const clean = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  if (clean === AUTHORITY_INVITE_PATH) return AUTHORITY_INVITE_PATH;
  const next = returnHost
    ? `${AUTHORITY_INVITATION_PATH}?return=${returnHost}`
    : AUTHORITY_INVITATION_PATH;
  return AUTHORITY_INVITE_NEXT.test(next) ? next : AUTHORITY_INVITATION_PATH;
}

/** Where to send a signed-out person: sign-in, which comes back to this page. */
export function authorityInviteSignInPath(pathname: string, returnHost: string | null): string {
  return `/sign-in?next=${encodeURIComponent(authorityInviteNext(pathname, returnHost))}`;
}

const KEY = "academorix-authority-invite";

/**
 * Flags this tab as on its way to an Oversight invitation: the invited person has no console role,
 * and the sign-in that follows must keep their session for this page instead of refusing it.
 * Presentation only: the server decides who may accept.
 */
export function rememberAuthorityInvite(): void {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    // storage unavailable: the `next` of the sign-in page still says it
  }
}

/** Forget the flag: the invitation was accepted, refused or left. */
export function forgetAuthorityInvite(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

function currentSearch(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

/** Whether a sign-in in this tab is on its way to the invitation page (`next`, or the tab's flag). */
export function authorityInvitePending(search: string = currentSearch()): boolean {
  const next = new URLSearchParams(search).get("next");
  if (next && AUTHORITY_INVITE_NEXT.test(next)) return true;
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** What the page's lookup answered: the server's state, `failed` (not asked), or null (still asking). */
export type AuthorityInviteLookup = "open" | "expired" | "used" | "unknown" | "failed" | null;

/** What the accept's refusal means for the page. */
export type AuthorityInviteRefusal = "sign_in" | "unusable" | "failed";

/**
 * An accept's refusal (the identity client's error code) → what the page does. No session is a
 * sign-in; the server's one answer for an invitation this account can't use is "unusable"; anything
 * else (offline, rate limited) is a try again.
 */
export function authorityInviteRefusal(code: string | null | undefined): AuthorityInviteRefusal {
  if (code === "unauthenticated") return "sign_in";
  if (code === "method_unavailable") return "unusable";
  return "failed";
}

/** Where the page is. */
export type AuthorityInvitePhase = "idle" | "done" | "unusable";

/** The page's screen. */
export type AuthorityInviteView =
  | "invalid"
  | "loading"
  | "failed"
  | "expired"
  | "used"
  | "unknown"
  | "sign_in"
  | "ask"
  | "done"
  | "unusable";

/**
 * The screen for a token, the lookup, the session and the page's phase. A finished page (done,
 * unusable) stays as it is whatever the session does next.
 */
export function authorityInviteView(i: {
  token: string | null;
  lookup: AuthorityInviteLookup;
  /** Whether anyone is signed in on this host; null while it is being asked. */
  signedIn: boolean | null;
  phase: AuthorityInvitePhase;
}): AuthorityInviteView {
  if (i.phase === "done") return "done";
  if (i.phase === "unusable") return "unusable";
  if (!i.token) return "invalid";
  if (i.lookup === null) return "loading";
  if (i.lookup !== "open") return i.lookup;
  if (i.signedIn === null) return "loading";
  return i.signedIn ? "ask" : "sign_in";
}

/**
 * Where the browser goes once the invitation is accepted: the authority's own sign-in
 * (`https://<host>/auth/start`), only for the `return` host the server answered `found` as an
 * authority's (checked); null otherwise (the page then says to open the authority's address).
 */
export function authorityInviteContinueUrl(
  returnHost: string | null,
  realm: { status: string; host?: string | null; kind?: string; checked?: boolean },
): string | null {
  if (!returnHost || realm.status !== "found") return null;
  if (realm.kind !== "authority" || realm.checked !== true) return null;
  return realm.host === returnHost ? `https://${returnHost}/auth/start` : null;
}
