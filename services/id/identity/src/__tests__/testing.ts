import { getAuth } from "../modules/identity/services/better-auth.service";
import { devOutboxEntry } from "../modules/identity/services/mailer.service";

/*
 * Test helpers for the identity service's own and its neighbours' tests (never imported by
 * production code). A verification link is clicked the way a browser does it, over HTTP, because
 * only a request can carry the sign-up nonce cookie that keeps a password (unproven-access.ts); a
 * direct `auth.api.verifyEmail` call has no request and so keeps no password.
 */

/** `name=value`, the pair a browser stores and sends back, from a `Set-Cookie` value. */
export const cookiePair = (setCookie: string): string => setCookie.split(";")[0]!.trim();

/**
 * Click the last verification link emailed to `address` (the dev outbox), sending `cookie` (the
 * pair from the sign-up response) when the click is meant to come from the signing-up browser.
 */
export async function clickVerificationLink(address: string, cookie?: string): Promise<Response> {
  const entry = devOutboxEntry(address);
  if (entry?.kind !== "verify_email") throw new Error("no verification link was emailed");
  return getAuth().handler(new Request(entry.url, { headers: cookie ? { cookie } : {} }));
}
