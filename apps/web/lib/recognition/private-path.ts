/**
 * A certificate number, a QR token, a pay link token, a join token, a share token, a document
 * signing id and a magic-link token in the address are credentials of their own: they never go to
 * analytics or to an error report. `maskPrivatePath` turns the address into its route
 * (`/c/:token`, `/check/:number`, `/pay/:token`, `/join/:token`, `/s/:token`,
 * `/documents/sign/:id`), with or without a language prefix, and drops the query and the hash of a
 * private address (`?redirect_status=...`, `?token=...`). `/auth/magic` has no credential in the
 * path but one in the query, so its query goes too. Pure, so the client analytics, the error
 * scrubber and the node test all use the one rule. A new credential-in-the-path page is added to
 * `ROUTES` here and nowhere else.
 */
const ROUTES: Record<string, string> = {
  c: ":token",
  check: ":number",
  pay: ":token",
  join: ":token",
  s: ":token",
  "documents/sign": ":id",
};
const PRIVATE = new RegExp(
  `^(\\/(?:[a-z]{2,3}(?:-[a-z]{2,4})?))??\\/(${Object.keys(ROUTES).join("|")})\\/[^/?#]+`,
  "i",
);
const MAGIC = /^((?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)??\/auth\/magic)\/?(?=[?#]|$)/i;
const dropQueryAndHash = (rest: string) => rest.replace(/[?#][\s\S]*$/, "");

/**
 * Is this address a private one (a credential in the path, or in the query for `/auth/magic`)?
 * Same patterns as `maskPrivatePath`, so the two can never disagree. A query, a hash, a trailing
 * slash and a language prefix do not change the answer; `/check` (the form, no number) and
 * `/pay` alone are public. The landing loads no destination script (GA4, Meta Pixel, Google Ads,
 * PostHog) while this is true, because those libraries read the real address themselves.
 */
export function isPrivatePath(path: string): boolean {
  return PRIVATE.test(path) || MAGIC.test(path);
}

export function maskPrivatePath(path: string): string {
  const m = PRIVATE.exec(path);
  if (m) {
    const kind = (m[2] ?? "").toLowerCase();
    return `${m[1] ?? ""}/${kind}/${ROUTES[kind]}${dropQueryAndHash(path.slice(m[0].length))}`;
  }
  const g = MAGIC.exec(path);
  return g ? (g[1] ?? path) : path;
}

/**
 * The href a click event may carry: only an internal address (starts with one slash), masked by the
 * same rule. Anything else (external, protocol-relative, empty) is not sent.
 */
export function maskClickHref(href: string | null | undefined): string | undefined {
  if (!href || !href.startsWith("/") || href.startsWith("//")) return undefined;
  return maskPrivatePath(href);
}

/** The same for a full URL (an error report's request URL); the query and hash go too. */
export function maskPrivateUrl(url: string): string {
  const cut = url.split(/[?#]/)[0] ?? url;
  try {
    const u = new URL(cut);
    return `${u.origin}${maskPrivatePath(u.pathname)}`;
  } catch {
    return maskPrivatePath(cut);
  }
}
