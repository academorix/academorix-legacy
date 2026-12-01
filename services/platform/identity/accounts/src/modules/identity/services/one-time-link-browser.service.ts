import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { GenericEndpointContext } from "better-auth";
import { appMeta } from "encore.dev";

import { db } from "../../../infra/database";
import type { LinkBrowser, LinkChecks } from "../functions/one-time-links.function";
import { authSecret } from "./secrets.service";

/*
 * A sign-in link works only in the browser that asked for it (ACA-2233 item 1, after ACA-2199; the Ops link's rule,
 * operator-sign-in.ts). The page's `__Host-otl` nonce (one-time-links.ts) proves only that the confirm came from the
 * page; it says nothing about WHO asked for the link, so a full-browser mail scanner that loads the page and presses
 * its button would still sign itself in. So:
 *
 *   request   `POST /auth/sign-in/magic-link` from a browser (it has an Origin) keeps this browser's random value in
 *             an HttpOnly cookie (or gives it one), for EVERY address, known or not, before anything is decided, so
 *             the answer's cookies say nothing about accounts. The browser keeps ONE value for all its requests, so a
 *             second emailed link never breaks the first one. A link that is mailed stores the value's keyed hash
 *             beside it (`one-time-link-browser:<SHA-256 of the token>`, the link's fifteen minutes).
 *   confirm   `POST /auth/links/confirm` for a bound link goes on to Better Auth only with that cookie. Another
 *             browser (a scanner, a forwarded mail, another device) gets a page that says so and consumes nothing:
 *             the person opens the link where they asked, or types the email's code in that tab (sign-in-code.ts).
 *   unbound   a link nobody's browser asked for: the native app (no Origin; its link opens the app, which confirms
 *             with JSON and its bearer) and links our own server code mails. Those keep the page and the POST only.
 *
 * The other two one-time links need nothing more: the delete-account callback already needs the account's own
 * session (Better Auth `deleteUserCallback`), and an email-verification click from another browser verifies the
 * address WITHOUT the sign-up's password (unproven-access.ts), on purpose (an operator's resend).
 *
 * Never logs the token, the value or the address.
 */

/** The link's own lifetime (better-auth.ts `magicLink.expiresIn`). */
export const MAGIC_LINK_TTL_SECONDS = 15 * 60;

/**
 * The cookie's name. The environment is in it: production's cookie may be `Domain=academorix.com` (the session
 * cookie's attributes) and would reach other environments' hosts under that domain.
 */
export const linkBrowserCookieName = (): string =>
  `academorix-link-browser-${(appMeta().environment.name || "local").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

const VALUE = /^[A-Za-z0-9_-]{43}$/;

/** The `verification` row that holds the asking browser's hash beside a link (never the token itself). */
export const linkBrowserIdentifier = (token: string): string =>
  `one-time-link-browser:${createHash("sha256").update(token).digest("base64url")}`;

/** Keyed hash of a browser's value (the value itself lives only in its cookie). */
export function hashLinkBrowser(value: string): string {
  const key = authSecret() ?? "academorix-local-one-time-link-key";
  return createHmac("sha256", key).update(`one-time-link-browser\n${value}`).digest("base64url");
}

/** Every well-formed value a `Cookie` header carries under this environment's name (a stale twin never decides). */
export function linkBrowserValues(cookieHeader: string | null | undefined): string[] {
  const name = linkBrowserCookieName();
  const out: string[] = [];
  for (const part of (cookieHeader ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      const v = part.slice(i + 1).trim();
      if (VALUE.test(v)) out.push(v);
    }
  }
  return out.slice(0, 5);
}

/**
 * On a browser's link request: keep this browser's value (or give it a fresh one) for another fifteen minutes and
 * return its hash, for `bindLinkToBrowser` once a link is mailed. Called for every address (see `request` above).
 */
export function markLinkBrowser(ctx: GenericEndpointContext): string {
  const held = linkBrowserValues(ctx.headers?.get("cookie"))[0];
  const value = held ?? randomBytes(32).toString("base64url");
  // Better Auth's own attributes (Secure, HttpOnly, SameSite=Lax, the session cookie's domain), under our name.
  const { attributes } = ctx.context.createAuthCookie("link_browser", {
    maxAge: MAGIC_LINK_TTL_SECONDS,
  });
  ctx.setCookie(linkBrowserCookieName(), value, attributes);
  return hashLinkBrowser(value);
}

type VerificationStore = GenericEndpointContext["context"]["internalAdapter"];

/** A link was mailed: it works only where `browserHash` came from, for the link's own lifetime. */
export async function bindLinkToBrowser(
  store: VerificationStore,
  token: string,
  browserHash: string,
): Promise<void> {
  await store.createVerificationValue({
    identifier: linkBrowserIdentifier(token),
    value: browserHash,
    expiresAt: new Date(Date.now() + MAGIC_LINK_TTL_SECONDS * 1000),
  });
}

const sameHash = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Which browser a confirm comes from, for a magic link's token (see `confirm` and `unbound` above). */
export async function linkBrowserOf(
  token: string,
  cookieHeader: string | undefined,
): Promise<LinkBrowser> {
  const row = await db.queryRow<{ value: string }>`
    SELECT value FROM "verification"
     WHERE identifier = ${linkBrowserIdentifier(token)} AND "expiresAt" > now()
     ORDER BY "createdAt" DESC
     LIMIT 1`;
  if (!row) return "unbound";
  const held = linkBrowserValues(cookieHeader).map(hashLinkBrowser);
  return held.some((h) => sameHash(h, row.value)) ? "this" : "other";
}

/**
 * Better Auth's own row for a magic link. The plugin runs with `storeToken: "hashed"` (F-13, ACA-2216), so the
 * row names the token's SHA-256 in unpadded base64url (its `defaultKeyHasher`), never the token itself.
 */
export function magicLinkIdentifier(token: string): string {
  return `magic-link:${createHash("sha256").update(token).digest("base64url")}`;
}

/** Whether a magic link is still unused and in date (Better Auth's own row, `magicLinkIdentifier`). */
export async function isMagicLinkLive(token: string): Promise<boolean> {
  const row = await db.queryRow<{ one: number }>`
    SELECT 1 AS one FROM "verification"
     WHERE identifier = ${magicLinkIdentifier(token)} AND "expiresAt" > now()
     LIMIT 1`;
  return row !== null;
}

/** The checks the raw `/auth/*` handler gives the one-time-link guard. */
export const linkChecks: LinkChecks = { browserOf: linkBrowserOf, isLive: isMagicLinkLive };
