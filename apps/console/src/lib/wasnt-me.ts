/*
 * "This wasn't me" (`/security/wasnt-me#token=…`, ACA-2901 f4; ACA-2952: the token in the fragment): the page an email-unlock notice
 * links to, as pure rules so its order is tested without React (wasnt-me.test.ts).
 *
 *   no token / a malformed one   "invalid": nothing is sent
 *   signed out                    the normal sign-in, then back to this exact page
 *   signed in                     what happened and the choice: End every session, or It was me.
 *                                 Nothing ends until the button is pressed (a link opened by a
 *                                 mail scanner or a preview never ends a session)
 *   step_up_required              "Confirm it's you" (the shared second step), then the same
 *                                 request once more: the server's sign-in or step-up check
 *   done                          every session ended, this one too: sign in again
 *   used / expired / invalid      the link's own line (the server's answer); never a guess
 *
 * The server decides everything (the flag, the token, the member, the check); the page only asks
 * and reports. The token is a credential: it never stays in the address (boot takes it out of the
 * fragment, lib/link-credentials.ts), in `next` or a log.
 */

/** The token from the page's query, when it has the link's shape; null otherwise. */
export function wasntMeTokenFrom(search: string): string | null {
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  return /^wm1\.[A-Za-z0-9_-]{10,1024}\.[A-Za-z0-9_-]{20,128}$/.test(token) ? token : null;
}

/**
 * This page's own address (where sign-in comes back to): the bare page. ACA-2952: the token is held
 * since boot (lib/link-credentials.ts), never in `next`.
 */
export const wasntMePagePath = (_token: string): string => "/security/wasnt-me";

/** What the server's refusal means for the page. */
export type WasntMeRefusal =
  | "confirm"
  | "used"
  | "expired"
  | "invalid"
  | "sign_in_again"
  | "failed";

/** A refusal's stable code (`stableErrorCode` of the API error) → what the page does. */
export function wasntMeRefusal(code: string | null | undefined): WasntMeRefusal {
  switch (code) {
    case "step_up_required":
      return "confirm";
    case "identity_wasnt_me_link_used":
      return "used";
    case "identity_wasnt_me_link_expired":
      return "expired";
    case "identity_wasnt_me_link_invalid":
      return "invalid";
    case "identity_session_has_ended_sign_in_again":
    case "identity_sign_in_again_to_confirm":
    case "identity_not_available_in_support_session":
      return "sign_in_again";
    default:
      return "failed";
  }
}

/** Where the page is. */
export type WasntMePhase = "idle" | "done" | "used" | "expired" | "invalid" | "sign_in_again";

/** The page's screen. */
export type WasntMeView =
  | "invalid"
  | "loading"
  | "sign_in"
  | "ask"
  | "done"
  | "used"
  | "expired"
  | "sign_in_again";

/**
 * The screen for a token, the session's status and the page's phase. A finished page (done, used,
 * expired) stays as it is whatever the session does next: the sessions have just ended.
 */
export function wasntMeView(i: {
  token: string | null;
  status: "loading" | "signed_out" | "ready";
  phase: WasntMePhase;
}): WasntMeView {
  if (!i.token || i.phase === "invalid") return "invalid";
  if (i.phase === "done" || i.phase === "used" || i.phase === "expired") return i.phase;
  if (i.status === "loading") return "loading";
  if (i.status === "signed_out") return "sign_in";
  if (i.phase === "sign_in_again") return "sign_in_again";
  return "ask";
}
