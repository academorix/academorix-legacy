/*
 * "Undo an address change" (`/email/undo#token=…`, ACA-2977; ACA-2771 is the server side; ACA-2952: the
 * token in the fragment): the page the previous address's "This wasn't me" mail links to, as pure
 * rules so its order is tested without React (email-undo.test.ts).
 *
 *   no token / a malformed one   "invalid": nothing is sent
 *   a token of the link's shape   "ask": what the button does, and the choice: Restore my previous
 *                                 address, or It was me. Nothing is sent until the button is pressed
 *                                 (a link opened by a mail scanner or a preview never undoes a change)
 *   done                          the previous address is back, every session ended; the answer says
 *                                 whether a password-reset link was sent or the account is recovered
 *                                 through Ops
 *   gone                          the server's one answer for an expired, used or unknown link
 *   anything else                 the request failed: a toast with the error's own words (the page
 *                                 stays on "ask" so the button can be pressed again)
 *
 * No session is needed or asked for: the previous mailbox is the proof (POST /identity/email/undo
 * `{ token }`). The server decides everything (the window, the single use, the rate limit); the page
 * only asks and reports. The token is a credential: it never stays in the address (boot takes it out
 * of the fragment, link-credentials.ts), in `next` or a log.
 */

/** The route (also named in link-credentials.ts and the Worker's old-link redirect). */
export const EMAIL_UNDO_PATH = "/email/undo";

/** The link's token: 32 random bytes, base64url (identity `UNDO_TOKEN`). */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** The token from the page's query, when it has the link's shape; null otherwise. */
export function emailUndoTokenFrom(search: string): string | null {
  const token = new URLSearchParams(search).get("token")?.trim() ?? "";
  return TOKEN_SHAPE.test(token) ? token : null;
}

/** What the server's refusal means for the page. */
export type EmailUndoRefusal = "gone" | "failed";

/** A refusal's stable code (`stableErrorCode` of the API error) → what the page does. */
export function emailUndoRefusal(code: string | null | undefined): EmailUndoRefusal {
  return code === "identity_email_undo_gone" ? "gone" : "failed";
}

/** Where the page is. */
export type EmailUndoPhase = "idle" | "done" | "gone";

/** The page's screen. */
export type EmailUndoView = "invalid" | "ask" | "done" | "gone";

/** The screen for a token and the page's phase. A finished page stays as it is. */
export function emailUndoView(i: { token: string | null; phase: EmailUndoPhase }): EmailUndoView {
  if (i.phase === "done") return "done";
  if (i.phase === "gone") return "gone";
  return i.token ? "ask" : "invalid";
}

/** How the member gets back in after an undo (the server's answer, `EmailChangeUndone.recovery`). */
export type EmailUndoRecovery = "reset_link_sent" | "ops_recovery";

/** The catalogue key of the line that says what happens next, for the server's recovery answer. */
export function emailUndoNextKey(
  recovery: EmailUndoRecovery,
): "auth.emailUndo.done.ops" | "auth.emailUndo.done.resetLink" {
  return recovery === "ops_recovery" ? "auth.emailUndo.done.ops" : "auth.emailUndo.done.resetLink";
}
