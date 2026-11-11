import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

import { ALL_SITE_APEXES } from "../../lib/env-config";
import { isOpaqueOriginWithSession, isSiteUrl, siteUrlIn } from "../../lib/site-hosts";

/*
 * Academy websites are never a trusted origin (ADR-0021 §4, review S1). While they live under
 * `academorix.com` (`<slug>.sites.academorix.com`) they are same-site with the API and fall
 * inside the `https://*.academorix.com` entries of Better Auth's `trustedOrigins` and of the
 * API's CORS list. A site is public, academy-written content, so:
 *
 *   - a request whose `Origin` is a site host is refused by `/auth/*` and by the authHandler
 *     (every authenticated endpoint), whatever credential it carries; so is `Origin: null` sent
 *     with the session cookie (a page hiding its origin);
 *   - a sign-in, magic-link, verification or reset request may not name a site URL as its
 *     `callbackURL` / `redirectTo` / … (body or query), so no sign-in lands on a site.
 *
 * The apex list is every environment's (current and former): a staging site is refused by
 * production and the reverse.
 */

export const SITE_ORIGIN_REFUSAL = "This origin can't use Academorix sign-in.";
export const SITE_CALLBACK_REFUSAL = "That return address isn't allowed.";

/** True when an `Origin` header value is an academy website. */
export const isSiteOrigin = (origin: string | null | undefined): boolean =>
  isSiteUrl(origin, ALL_SITE_APEXES);

/** `Origin: null` sent with the session cookie: a page hiding where it came from (review R5). */
export const isOpaqueSessionOrigin = isOpaqueOriginWithSession;

/** Why an auth request is refused, or null: its Origin, then any redirect field it carries. */
export function siteRefusal(input: {
  origin?: string | null;
  cookie?: string | null;
  body?: unknown;
  query?: unknown;
}): "origin" | "callback" | null {
  if (isSiteOrigin(input.origin) || isOpaqueOriginWithSession(input.origin, input.cookie))
    return "origin";
  if (siteUrlIn(input.body, ALL_SITE_APEXES) || siteUrlIn(input.query, ALL_SITE_APEXES))
    return "callback";
  return null;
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
