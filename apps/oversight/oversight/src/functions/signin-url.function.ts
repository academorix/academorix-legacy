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
export const INVITATION_ACCEPT_PATH = "/auth/invitation";

/**
 * An invitation's token from the page's FRAGMENT (`/invitation#token=…`, ACA-2952 u5), or null. A
 * fragment never reaches a server, a log or a `Referer`.
 */
export function invitationTokenOf(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  return token && /^[\w-]{16,256}$/.test(token) ? token : null;
}

/** The fields of the hand-off: a form POST to the Worker, the token in the BODY, never a URL. */
export function invitationAcceptForm(token: string): {
  action: string;
  fields: [string, string][];
} {
  return { action: INVITATION_ACCEPT_PATH, fields: [["token", token]] };
}
