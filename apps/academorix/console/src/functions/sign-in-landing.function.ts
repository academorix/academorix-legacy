import { isApiError } from "@academorix/api";

import { aiApprovePending } from "./ai-approve";
import { aiBriefStopPending } from "./ai-brief-stop";
import { AUTHORITY_INVITE_PATH, authorityInvitePending } from "./authority-invite";
import { chatLinkPending } from "./chat-link";
import { pendingInvite } from "./invite-flow.function";
import { oauthConnectPending } from "./oauth-authorize";

/*
 * Where a finished console sign-in lands (ACA-3091). Once the session exists the console reads `me`;
 * this decides what that answer means, as a pure function so the order is tested without React
 * (sign-in-landing.test.ts). `ConsoleSessionProvider.finish()` and the sign-in page's `enter()` use it.
 *
 *   `me` answered, console role            "enter": the console opens on this `me`
 *   `me` answered, no role, a page waits   "enter": a staff invite, an Oversight invitation, a consent,
 *                                          approval, opt-out or chat-link page keeps the session
 *   `me` answered, no role, nothing waits  "no_console": signed out again, the app-only words
 *   `me` refused "no academy", a page waits "continue": an invited official (or invitee) with no academy
 *                                          yet keeps the session and goes on to that page, which reads
 *                                          the session itself; never "Sign-in failed"
 *   any other failure                      thrown as it was: a lost connection, a 5xx or an ended
 *                                          session still shows the sign-in page's own error
 *
 * Once signed in, the dashboard's own "no academy" redirect (`noAcademyRedirect`) follows the same
 * pages: an official whose tab is on its way to the Oversight invitation goes back to it, never to
 * sign-up's "create your academy".
 *
 * Presentation only: the server decides whether the invitation is this account's (ACA-2998 F22).
 */

/**
 * Whether this tab's sign-in goes on to a page that runs with no academy and no console role, so the
 * session is kept for it instead of refused (ACA-3091): a staff invite (the invite page accepts and
 * enters the academy), an outside assistant's consent screen (ACA-2714), an email approval link
 * (ACA-2724), a morning brief's opt-out link (ACA-2736), linking a chat to the Assistant (ACA-2718),
 * or an Oversight invitation (ACA-2998 F22). Presentation only: the server decides each of them.
 *
 * @returns True while one of those pages waits for this sign-in; false in a tab where none does (a
 *   family's code sign-in then gets the app-only words).
 */
export function signInContinues(): boolean {
  return (
    pendingInvite() ||
    oauthConnectPending() ||
    aiApprovePending() ||
    aiBriefStopPending() ||
    chatLinkPending() ||
    authorityInvitePending()
  );
}

/** Where sign-up's "create your academy" step lives. */
export const FINISH_SIGN_UP_PATH = "/sign-up?step=academy";

/**
 * Where the dashboard sends a signed-in person whose `me` answers "no academy" (ACA-3091), or null to
 * stay. The sign-in host's own pages and sign-up route the person themselves; an impersonation
 * session and a staff invitee (whose academy arrives when they accept) stay as before. A tab on its
 * way to the Oversight invitation goes back to the invitation (`/authority-invite`, which reads the
 * held token), never to sign-up: an invited official has no academy to create. Everyone else
 * finishes sign-up as before.
 *
 * @param i.signedIn - Whether the console holds a session in this tab.
 * @param i.onSignup - Whether the person is on sign-up already.
 * @param i.ownRouting - Whether the page is one of the sign-in host's own (it honours `next`).
 * @param i.noAcademy - Whether `me` answered "no academy" (`permission_denied`).
 * @param i.supportSession - Whether this is an impersonation session (spec 046).
 * @param i.staffInvite - Whether a staff invite waits in this tab (`pendingInvite()`).
 * @param i.authorityInvite - Whether this tab is on its way to the Oversight invitation
 *   (`authorityInvitePending()`).
 * @returns The path to replace the page with, or null.
 */
export function noAcademyRedirect(i: {
  signedIn: boolean;
  onSignup: boolean;
  ownRouting: boolean;
  noAcademy: boolean;
  supportSession: boolean;
  staffInvite: boolean;
  authorityInvite: boolean;
}): string | null {
  if (!i.signedIn || i.onSignup || i.ownRouting || !i.noAcademy) return null;
  if (i.supportSession || i.staffInvite) return null;
  if (i.authorityInvite) return AUTHORITY_INVITE_PATH;
  return FINISH_SIGN_UP_PATH;
}

/**
 * Whether a failed `me` is the server's answer "this account has no academy here" (a 4xx about the
 * academy context: `permission_denied`, or `not_found` for an academy the account is not in), rather
 * than a read that got no answer or a session that is gone.
 *
 * @param e - What `me` rejected with.
 * @returns True only for those two answers.
 */
export function isNoAcademyAnswer(e: unknown): boolean {
  return isApiError(e, "permission_denied") || isApiError(e, "not_found");
}

/** Where a finished sign-in goes, with the `me` it read when there is one. */
export type SignInLanding<M> =
  | { kind: "enter"; me: M }
  | { kind: "continue" }
  | { kind: "no_console"; me: M };

/**
 * Reads `me` after a sign-in and decides where the person lands (see the table above).
 *
 * @param i.readMe - The `me` read (`api.me`).
 * @param i.continuing - Whether this tab's sign-in goes on to a page that runs without an academy or
 *   a console role (`signInContinues()`).
 * @param i.holdsConsole - Whether a `me` may hold a console session (`holdsConsoleSession`).
 * @returns The landing; rejects with the read's own error for anything but a "no academy" answer
 *   while a page waits.
 */
export async function signInLanding<M>(i: {
  readMe: () => Promise<M>;
  continuing: boolean;
  holdsConsole: (me: M) => boolean;
}): Promise<SignInLanding<M>> {
  let me: M;
  try {
    me = await i.readMe();
  } catch (e) {
    if (i.continuing && isNoAcademyAnswer(e)) return { kind: "continue" };
    throw e;
  }
  if (!i.continuing && !i.holdsConsole(me)) return { kind: "no_console", me };
  return { kind: "enter", me };
}
