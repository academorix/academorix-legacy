/** Pages that run with a session that has no console role yet: sign-up, invite, onboarding. */
export const roleless = (path: string) =>
  path === "/sign-up" || path === "/invite/accept" || path.startsWith("/onboarding/");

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
 * Whether the console asks the server to sign out when `me` answers 401. A tab that held a session
 * (the start-up check saw one, or the person signed in here) ends it; a visit that never held one
 * (the check was refused or unanswered, so the console only assumed one) has nothing to end, and a
 * sign-out request from a visitor can only fail (ACA-2259).
 */
export function onUnauthenticated(held: boolean): { ended: "expired"; serverSignOut: boolean } {
  return { ended: "expired", serverSignOut: held };
}
