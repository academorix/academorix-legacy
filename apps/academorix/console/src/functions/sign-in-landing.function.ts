import { isApiError } from "@academorix/api";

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
 * Presentation only: the server decides whether the invitation is this account's (ACA-2998 F22).
 */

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
 *   a console role (`signInContinues()` in console-session.tsx).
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
