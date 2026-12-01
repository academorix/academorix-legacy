/*
 * The Cloudflare Turnstile siteverify request body for sign-up and the web sign-in link (ACA-2430).
 *
 * Pure (no Encore import), so a plain unit test proves exactly what leaves for Cloudflare. Data
 * minimisation (ACA-2952, 1 Dec 2026): the secret key and the widget token only, never the
 * visitor's IP address. `remoteip` is optional in Cloudflare's API, and the check of the answer
 * (success, `action`, host, fail closed) does not depend on it.
 */

/** What siteverify needs: our secret key and the token the widget handed the browser. */
export interface SiteverifyInput {
  secret: string;
  token: string;
}

/**
 * The siteverify form body: `secret` and `response`, nothing else (no `remoteip`).
 *
 * @param input - the secret key and the widget token; neither is ever logged or returned.
 * @returns the `application/x-www-form-urlencoded` body for `POST /turnstile/v0/siteverify`.
 */
export function siteverifyBody(input: SiteverifyInput): URLSearchParams {
  return new URLSearchParams({ secret: input.secret, response: input.token });
}
