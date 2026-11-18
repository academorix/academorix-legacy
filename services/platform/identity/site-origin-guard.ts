import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

import { ALL_SITE_APEXES, envConfig } from "../../lib/env-config";
import {
  hasSessionCookie,
  isOpaqueOriginWithSession,
  isSiteUrl,
  siteRedirectIn,
} from "../../lib/site-hosts";

/*
 * Academy websites are never a trusted origin (ADR-0021 §4, review S1). While they live under
 * `academorix.com` (`<slug>.sites.academorix.com`) they are same-site with the API and fall
 * inside the `https://*.academorix.com` entries of Better Auth's `trustedOrigins` and of the
 * API's CORS list. A site is public, academy-written content, so:
 *
 *   - a request whose `Origin` is a site host is refused by `/auth/*` and by the authHandler
 *     (every authenticated endpoint), whatever credential it carries; so is `Origin: null` sent
 *     with the session cookie (a page hiding its origin);
 *   - a sign-in, magic-link, verification or reset request may not name a site URL in a redirect
 *     field (`REDIRECT_FIELDS`: `callbackURL`, `redirectTo` …; body or query, at any depth), so
 *     no sign-in lands on a site. Other strings (a profile image URL) are not its business.
 *
 * On the API (`apiOriginRule`) the refusal never turns a public endpoint into a 403: a site
 * origin without a credential, and `Origin: null` with only a cookie, are simply anonymous.
 *
 * The apex list is every environment's (current and former): a staging site is refused by
 * production and the reverse.
 */

export const SITE_ORIGIN_REFUSAL = "This origin can't use Academorix sign-in.";
export const SITE_CALLBACK_REFUSAL = "That return address isn't allowed.";

/**
 * The hosts refused as an Origin or a return address: every academy-website apex, plus this
 * environment's `untrustedHosts` (staging-aws's internal `360.` and `pitch.` sites, which a
 * `*.academorix.online` wildcard would otherwise let in). `denied` is injectable for tests.
 */
const refusedHosts = (denied: readonly string[]): readonly string[] => [
  ...ALL_SITE_APEXES,
  ...denied,
];

/** True when an `Origin` header value is an academy website or a denied internal host. */
export const isSiteOrigin = (
  origin: string | null | undefined,
  denied: readonly string[] = envConfig().untrustedHosts,
): boolean => isSiteUrl(origin, refusedHosts(denied));

/** `Origin: null` sent with the session cookie: a page hiding where it came from (review R5). */
export const isOpaqueSessionOrigin = isOpaqueOriginWithSession;

/** Why an auth request is refused, or null: its Origin, then any redirect field it carries. */
export function siteRefusal(
  input: {
    origin?: string | null;
    cookie?: string | null;
    body?: unknown;
    query?: unknown;
  },
  denied: readonly string[] = envConfig().untrustedHosts,
): "origin" | "callback" | null {
  const hosts = refusedHosts(denied);
  if (isSiteOrigin(input.origin, denied) || isOpaqueOriginWithSession(input.origin, input.cookie))
    return "origin";
  if (siteRedirectIn(input.body, hosts) || siteRedirectIn(input.query, hosts)) return "callback";
  return null;
}

/**
 * What the authHandler does with a request's `Origin` before it looks at any credential. The
 * handler runs for `auth: false` endpoints too (Origin is one of its parameters), where throwing
 * `unauthenticated` means "run this request anonymously" and anything else fails the request:
 *
 *   refuse     a site Origin carrying a credential (session cookie or Authorization): 403 on
 *              every endpoint. A page on an academy website must never act as a signed-in user.
 *   anonymous  a site Origin with no credential (a site page calling a public endpoint is fine),
 *              and `Origin: null` whose only credential is the session cookie (the cookie is not
 *              trusted when the origin is hidden; a stale one must not block a public page).
 *              Public endpoints answer normally; authenticated ones answer 401.
 *   proceed    everything else: judged on its credentials as before.
 */
export function apiOriginRule(
  p: {
    origin?: string | null;
    cookie?: string | null;
    authorization?: string | null;
  },
  denied: readonly string[] = envConfig().untrustedHosts,
): "refuse" | "anonymous" | "proceed" {
  const credential = !!p.authorization?.trim() || hasSessionCookie(p.cookie);
  if (isSiteOrigin(p.origin, denied)) return credential ? "refuse" : "anonymous";
  if (!p.authorization?.trim() && isOpaqueOriginWithSession(p.origin, p.cookie)) return "anonymous";
  return "proceed";
}

/** The query of a request URL as plain fields (for the raw `/auth/*` handler). */
export function queryFields(url: string | undefined): Record<string, string> {
  try {
    return Object.fromEntries(new URL(url ?? "", "http://x").searchParams);
  } catch {
    return {};
  }
}

/** Better Auth plugin: every route refuses a site Origin and a site callback (body or query). */
export function siteOriginGuardPlugin(): BetterAuthPlugin {
  return {
    id: "academorix-site-origin-guard",
    hooks: {
      before: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const refusal = siteRefusal({
              origin: ctx.headers?.get("origin"),
              cookie: ctx.headers?.get("cookie"),
              body: ctx.body,
              query: ctx.query,
            });
            if (!refusal) return;
            throw new APIError("FORBIDDEN", {
              message: refusal === "origin" ? SITE_ORIGIN_REFUSAL : SITE_CALLBACK_REFUSAL,
            });
          }),
        },
      ],
    },
  };
}
