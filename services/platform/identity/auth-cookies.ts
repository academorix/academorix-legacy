import type { EnvConfig } from "../../lib/env-config";

/*
 * Better Auth's cookie options per environment (ACA-2766, ADR 0014 §4). Pure, so a test reads
 * the exact cookie names and flags each environment's configuration produces (auth-cookies.test.ts
 * runs it through Better Auth's own cookie getter).
 *
 *   production   `Domain=academorix.com`, shared by `auth.`, `console.` and `<slug>.`; `Secure`,
 *                `__Secure-` named.
 *   staging-aws  `Domain=academorix.online` (its own registrable domain), `Secure`, `__Secure-`.
 *   staging,     host-only (staging shares academorix.com with production, so its cookie never
 *   dev, preview widens), and still `Secure` and `__Secure-` named, set explicitly rather than
 *                left to Better Auth's guess from the base URL's scheme.
 *   local, test  plain `http://localhost`: no `Secure`, no prefix.
 */

/** The `advanced` cookie fields of Better Auth's options. */
export interface AuthCookieOptions {
  readonly useSecureCookies: boolean;
  readonly crossSubDomainCookies?: { readonly enabled: true; readonly domain: string };
}

/**
 * The cookie options for an environment. A domain-wide cookie is always `Secure`, whatever the
 * flag says: a cookie readable by every host under the apex must never travel over plain HTTP.
 */
export function authCookieOptions(
  c: Pick<EnvConfig, "secureCookies" | "sessionCookieDomain">,
): AuthCookieOptions {
  if (!c.sessionCookieDomain) return { useSecureCookies: c.secureCookies };
  return {
    useSecureCookies: true,
    crossSubDomainCookies: { enabled: true, domain: c.sessionCookieDomain },
  };
}
