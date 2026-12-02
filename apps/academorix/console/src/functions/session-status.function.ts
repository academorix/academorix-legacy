/** Pages that run with a session that has no console role yet: sign-up, invite, onboarding. */
export const roleless = (path: string) =>
  path === "/sign-up" ||
  path === "/invite/accept" ||
  path.startsWith("/onboarding/") ||
  // The OAuth consent screen (ACA-2714): a family member connects their own assistant with no
  // console role; the server decides what they may allow.
  path === "/oauth/authorize" ||
  // An email approval link (ACA-2724): a family member approves a change the assistant proposed
  // to them with no console role; the server decides whose link it is.
  path === "/ai/approve" ||
  // A morning brief's opt-out link (ACA-2736): a family member stops their own brief with no
  // console role; the server decides whose brief it is.
  path === "/ai/brief/stop" ||
  // Linking a chat to the Assistant (ACA-2718): a family member links their own chat the same way.
  path === "/link/chat" ||
  // The Oversight invitation (ACA-2998 F22): the invited official has no console role and may have no
  // academy; the server decides whether this account is the invited one.
  path === "/authority-invite" ||
  path === "/authority-invitation" ||
  // The person's own account on the sign-in host (ACA-2852): linked sign-ins and account deletion for
  // someone in no academy, or in one with no console role. The server decides every change.
  path === "/account";

/** The gate's view of the session. A signed-in person is never "signed_out" because of a missing role. */
export function sessionStatus(i: {
  signedIn: boolean | undefined;
  hasMe: boolean;
  hasRole: boolean;
  /** `me` failed with something other than "unauthenticated" (a transient error). */
  meFailed: boolean;
  path: string;
}): "loading" | "signed_out" | "ready" {
  if (i.signedIn === undefined) return "loading";
  if (!i.signedIn) return "signed_out";
  // Mid-onboarding the academy (and so the role) may not exist yet: the journey runs on `me`.
  if (i.hasRole || (i.hasMe && roleless(i.path))) return "ready";
  return i.meFailed ? "ready" : "loading";
}

/** Codes of a real answer from the server (a 4xx): the session read was answered, not lost. */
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

/**
 * ACA-2928: the session read (`me`) failed for want of an answer — no connection, a timeout, a 5xx
 * (the API is down or in maintenance) — so no role is known. The route gate then shows the
 * can't-reach state, never "Your role can't see …": only a real answer (a 4xx, such as
 * permission_denied) is a statement about the role. Fail closed either way: no page content shows.
 */
export function sessionUnreachable(i: { hasMe: boolean; meError: unknown }): boolean {
  if (i.hasMe || i.meError === null || i.meError === undefined) return false;
  if (typeof i.meError !== "object") return true;
  const e = i.meError as { code?: unknown; status?: unknown; statusCode?: unknown };
  const status =
    typeof e.statusCode === "number" ? e.statusCode : typeof e.status === "number" ? e.status : 0;
  if (status >= 400 && status < 500) return false;
  return !(typeof e.code === "string" && ANSWER_CODES.has(e.code));
}

/**
 * Whether this `me` may hold a console session. Console staff do — including one whose academy
 * requires a second factor and whose grace period is over (`factorEnrolmentDue`): the server
 * empties their grants but keeps their console role, and the dashboard's FactorGate sends them
 * to Sign-in & security to enrol. A guardian or athlete (no console role) never does.
 */
export function holdsConsoleSession(
  me: { consoleRole?: string | null; factorEnrolmentDue?: boolean } | null | undefined,
): boolean {
  return Boolean(me?.consoleRole);
}

/**
 * What the console does when `me` answers 401. A tab that held a session (the start-up check saw
 * one, or the person signed in here) has an expired session: say so, and end it on the server too.
 * A visit that never held one (the check was refused or unanswered, so the console only assumed
 * one) has nothing to end: no "session ended" screen (ACA-2260) and no sign-out request, which
 * from a visitor can only fail (ACA-2259).
 */
export function onUnauthenticated(held: boolean): {
  ended: "expired" | null;
  serverSignOut: boolean;
} {
  return { ended: held ? "expired" : null, serverSignOut: held };
}

/**
 * Where a signed-out visitor goes, keeping the way back (spec 044 Requirement 9): an expired or
 * revoked session to the expiry screen, and anyone else, including a deliberate sign-out and a
 * visitor to a page that does not exist, to sign-in (never a "session ended"). A sign-out lands on
 * sign-in itself, with no "You're signed out" step (owner test, 27 Nov 2026; ui.md 5g.8): sign-in
 * says "Signed out" once, in a toast (`takeSignedOutNote`).
 */
export function signedOutTarget(
  ended: "expired" | "signed_out" | null,
  pathname: string,
  search: string,
): string {
  if (ended === "signed_out") return "/sign-in";
  const next = encodeURIComponent(pathname + search);
  return ended === "expired" ? `/session-expired?next=${next}` : `/sign-in?next=${next}`;
}

/*
 * "Signed out", once: the sign-out marks it (after the session, the cached `me` and the query cache
 * are cleared) and the sign-in page takes it on arrival, so one sign-out gives one toast however many
 * ways lead to sign-in (the gate's redirect, the old `/signed-out` address). Memory only: a full
 * reload (a UAE PASS sign-out) shows sign-in without it.
 */
let signedOutNote = false;

export function markSignedOut(): void {
  signedOutNote = true;
}

/** True once after a sign-out, then false until the next one. */
export function takeSignedOutNote(): boolean {
  const was = signedOutNote;
  signedOutNote = false;
  return was;
}
