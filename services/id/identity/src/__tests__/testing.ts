import { getAuth } from "../modules/identity/services/better-auth.service";
import { devOutboxEntry } from "../modules/identity/services/mailer.service";

/*
 * Test helpers for the identity service's own and its neighbours' tests (never imported by
 * production code). A verification link is clicked the way a browser does it, over HTTP, because
 * only a request can carry the sign-up nonce cookie that keeps a password (unproven-access.ts); a
 * direct `auth.api.verifyEmail` call has no request and so keeps no password.
 *
 * ACA-2952: every account email carries its credential in the URL FRAGMENT (`…#token=…`; mailer.ts
 * `withFragmentLinks`), which a browser never sends to a server. The helpers read it from there
 * only: a link that put the credential back in its query fails the test instead of passing quietly.
 */

/** `name=value`, the pair a browser stores and sends back, from a `Set-Cookie` value. */
export const cookiePair = (setCookie: string): string => setCookie.split(";")[0]!.trim();

/**
 * The credential `key` an emailed link carries in its fragment (ACA-2952). Throws when the query
 * carries it (the form ACA-2952 retired) or the fragment has none.
 */
export function fragmentCredential(url: string, key = "token"): string {
  const link = new URL(url);
  if (link.searchParams.has(key))
    throw new Error(`the link carries "${key}" in its query (ACA-2952: the fragment only)`);
  const value = new URLSearchParams(link.hash.slice(1)).get(key);
  if (!value) throw new Error(`the link carries no "${key}" in its fragment`);
  return value;
}

/**
 * The request Better Auth gets for an emailed verification link (`/auth/verify-email?callbackURL=…#token=…`).
 * The browser opens the page without the fragment; the page's script reads the token and POSTs it to
 * `/auth/links/confirm`, which hands Better Auth the original verify request (one-time-links.ts
 * `verifyUrlFor`): the same path and query with the token in the query. That last request is this one.
 */
export function verificationRequestUrl(emailed: string): string {
  const token = fragmentCredential(emailed);
  const link = new URL(emailed);
  link.hash = "";
  link.searchParams.set("token", token);
  return link.toString();
}

/**
 * Click the last verification link emailed to `address` (the dev outbox), sending `cookie` (the
 * pair from the sign-up response) when the click is meant to come from the signing-up browser.
 */
export async function clickVerificationLink(address: string, cookie?: string): Promise<Response> {
  const entry = devOutboxEntry(address);
  if (entry?.kind !== "verify_email") throw new Error("no verification link was emailed");
  return getAuth().handler(
    new Request(verificationRequestUrl(entry.url), { headers: cookie ? { cookie } : {} }),
  );
}
