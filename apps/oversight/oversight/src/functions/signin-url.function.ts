/*
 * Where the sign-in button goes. The Worker owns the round trip (`src/worker/auth.ts`): the page only links
 * to `/auth/start` with the page to open afterwards, and an optional hint of the method the person
 * chose, which the Academorix sign-in host may use or ignore. No PKCE, state or verifier here.
 * No imports: the node test runs this file as it is.
 */

export interface SignInHint {
  method?: "sso" | "passkey";
  /** A single sign-on button's key (`methods.sso[].key`). */
  provider?: string;
}

/** A path of this host: the page the person was on, so signing in lands there. Anything else is `/`. */
export function nextPath(pathname: string, search = ""): string {
  const path = `${pathname}${search}`;
  return /^\/(?![/\\])/.test(path) && !/^\/(auth|api|signed-out|invitation)(\/|$|\?)/.test(path)
    ? path
    : "/";
}

export function signInStartUrl(next: string, hint: SignInHint = {}): string {
  const q = new URLSearchParams({ next });
  if (hint.method) q.set("method", hint.method);
  if (hint.provider) q.set("provider", hint.provider);
  return `/auth/start?${q}`;
}

/** The Worker's route that sends a new official to the sign-in host to accept an invitation. */
export const invitationAcceptUrl = (token: string): string =>
  `/auth/invitation?token=${encodeURIComponent(token)}`;
