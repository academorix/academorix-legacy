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
