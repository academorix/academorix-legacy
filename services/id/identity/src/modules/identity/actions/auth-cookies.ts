import type { EnvConfig } from "../../../../../../platform/service-kit/env-config";

/*
 * Better Auth's cookie options per environment (ACA-2766, ADR 0014 §4). Pure, so a test reads
 * the exact cookie names and flags each environment's configuration produces (env-trust.test.ts
 * runs it through Better Auth's own cookie getter).
 *
 *   production   `Domain=academorix.com`, shared by `auth.`, `console.` and `<slug>.`; `Secure`,
 *                `__Secure-better-auth.*` named (Better Auth's default prefix, kept).
 *   staging      host-only, `Secure`, `__Secure-academorix-staging.*` named. Its hosts sit under
 *                academorix.com, so the browser sends them production's domain-wide cookies too;
 *                Better Auth keeps the last value of a repeated name, so staging needs names of its
 *                own (`__Secure-` alone only keeps a plain-HTTP page from planting a cookie; it does
 *                not stop a sibling HTTPS host, and never stops production's cookie arriving).
 *   staging-aws  `Domain=academorix.online` (its own registrable domain), `Secure`, `__Secure-`.
 *   dev, preview host-only on workers.dev (a public suffix), `Secure`, `__Secure-`.
 *   local, test  plain `http://localhost`: no `Secure`, no `__Secure-`.
 *
 * `Secure` and `__Secure-` are set explicitly rather than left to Better Auth's guess from the
 * base URL's scheme.
 */

/** The `advanced` cookie fields of Better Auth's options. */
export interface AuthCookieOptions {
  readonly useSecureCookies: boolean;
  /** The part of every cookie name before the dot: `__Secure-<prefix>.session_token`. */
  readonly cookiePrefix: string;
  readonly crossSubDomainCookies?: { readonly enabled: true; readonly domain: string };
}

/**
 * The cookie options for an environment. A domain-wide cookie is always `Secure`, whatever the
 * flag says: a cookie readable by every host under the apex must never travel over plain HTTP.
 */
export function authCookieOptions(
  c: Pick<EnvConfig, "secureCookies" | "sessionCookieDomain" | "cookiePrefix">,
): AuthCookieOptions {
  if (!c.sessionCookieDomain)
    return { useSecureCookies: c.secureCookies, cookiePrefix: c.cookiePrefix };
  return {
    useSecureCookies: true,
    cookiePrefix: c.cookiePrefix,
    crossSubDomainCookies: { enabled: true, domain: c.sessionCookieDomain },
  };
}

/**
 * True for a `name=value` cookie pair that is this environment's Better Auth session token, with or
 * without the `__Secure-` prefix. Only this environment's name: on staging the browser also sends
 * production's `__Secure-better-auth.session_token`, which is never a staging session.
 */
export function isSessionTokenPair(pair: string, cookiePrefix: string): boolean {
  const eq = pair.indexOf("=");
  if (eq < 0) return false;
  const name = pair.slice(0, eq);
  return (
    name === `${cookiePrefix}.session_token` || name === `__Secure-${cookiePrefix}.session_token`
  );
}
