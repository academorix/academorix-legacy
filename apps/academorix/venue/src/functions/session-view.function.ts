/*
 * What Venue shows for the session, as a pure rule (tested without a page). Venue reads the same session as the
 * console (the Better Auth cookie on this host) and never signs anyone in: a signed-out visitor goes to the
 * console's sign-in and back (ADR 0079 decision 4). A read that fails without an answer (no connection, a 5xx)
 * is the outage state with Retry, never a role message: only a real answer (a 4xx) is a statement about the person.
 */

export type SessionView = "loading" | "signed_out" | "outage" | "ready";

/** Codes of a real answer from the server (a 4xx): the read was answered, not lost. */
const ANSWER_CODES: ReadonlySet<string> = new Set([
  "invalid_argument",
  "failed_precondition",
  "permission_denied",
  "unauthenticated",
  "not_found",
  "already_exists",
  "aborted",
  "out_of_range",
]);

/** Whether an error is the server's answer rather than a missing one. */
export function isAnswer(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: unknown; status?: unknown; statusCode?: unknown };
  const status =
    typeof e.statusCode === "number" ? e.statusCode : typeof e.status === "number" ? e.status : 0;
  if (status >= 400 && status < 500) return true;
  return typeof e.code === "string" && ANSWER_CODES.has(e.code);
}

export function sessionView(i: {
  /** The start-up check: undefined until it answered; false = no session. */
  signedIn: boolean | undefined;
  /** The start-up check itself failed without an answer. */
  checkFailed: boolean;
  /** The `me` read answered. */
  hasMe: boolean;
  /** The `me` read's error, if it failed. */
  meError: unknown;
  /** The `me` read says "unauthenticated". */
  unauthenticated: boolean;
}): SessionView {
  if (i.checkFailed) return "outage";
  if (i.signedIn === undefined) return "loading";
  if (!i.signedIn || i.unauthenticated) return "signed_out";
  if (i.hasMe) return "ready";
  if (i.meError !== null && i.meError !== undefined)
    return isAnswer(i.meError) ? "ready" : "outage";
  return "loading";
}
