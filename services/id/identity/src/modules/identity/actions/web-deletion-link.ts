import { createHash, randomBytes } from "node:crypto";

/*
 * The website's account deletion link (ACA-2557, Legal v2.2 T10), the pure parts: the token, the
 * stored identifier and the page address. No Encore import, so the unit test runs anywhere.
 *
 * The token is 32 random bytes (base64url, 43 characters), mailed once and never stored: identity
 * keeps only its SHA-256 in Better Auth's one-time table (`verification`, value = the user id), so
 * the daily residue sweep and the account erase remove it like any other one-time row.
 */

/** How long an emailed deletion link works. */
export const WEB_DELETION_LINK_MINUTES = 60;

/** The `verification.identifier` prefix of a deletion link row. */
export const WEB_DELETION_IDENTIFIER_PREFIX = "account-deletion-web:";

/** A token as minted: 43 base64url characters. Anything else is refused before any lookup. */
export const WEB_DELETION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A new link token (32 random bytes, base64url). */
export const newWebDeletionToken = (): string => randomBytes(32).toString("base64url");

/** The row identifier for a token: the prefix and the token's SHA-256 (hex). */
export const webDeletionIdentifier = (token: string): string =>
  `${WEB_DELETION_IDENTIFIER_PREFIX}${createHash("sha256").update(token).digest("hex")}`;

/**
 * The page the link opens: `<site>/delete-account#token=<token>` (ACA-2952: the token in the fragment,
 * never the path or query), under the language prefix the request was made in (`/ar/…`; English has
 * none). A language the site does not serve gets English. An older `/delete-account/<token>` link is
 * redirected once by the site.
 */
export function webDeletionPageUrl(
  siteUrl: string,
  token: string,
  locale: string | null | undefined,
  siteLocales: readonly string[],
): string {
  const origin = siteUrl.replace(/\/+$/, "");
  const lang = locale?.toLowerCase();
  const prefix = lang && lang !== "en" && siteLocales.includes(lang) ? `/${lang}` : "";
  return `${origin}${prefix}/delete-account#${new URLSearchParams({ token }).toString()}`;
}
