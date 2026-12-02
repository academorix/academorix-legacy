/**
 * A certificate number, a QR token, a pay link token, a join token, a share token, a live score
 * token, a document signing id, an account deletion token and a magic-link token in the address are
 * credentials of their own: they never go to analytics or to an error report. `maskPrivatePath`
 * turns the address into its route (`/c/:token`, `/check/:number`, `/pay/:token`, `/join/:token`,
 * `/s/:token`, `/live/:token`, `/documents/sign/:id`, `/delete-account/:token`), with or without a
 * language prefix, and drops the query and the hash of a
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
  live: ":token",
  "documents/sign": ":id",
  "delete-account": ":token",
};
const PRIVATE = new RegExp(
  `^(\\/(?:[a-z]{2,3}(?:-[a-z]{2,4})?))??\\/(${Object.keys(ROUTES).join("|")})\\/[^/?#]+`,
  "i",
);
/**
 * The pages whose credential is in the query or the FRAGMENT, not the path: the magic link
 * (`/auth/magic?token=` or `#token=`) and, since ACA-2952, the fragment forms of the family invite
 * (`/join#token=…`), the account deletion link (`/delete-account#token=…`) and (u5) the live score
 * (`/live#token=…`) and the pay link (`/pay#token=…`). The page itself is
 * private: a destination library reads `location.href`, fragment included, before the page's own
 * script takes the token out of the address bar (ACA-2952 v1).
 */
const MAGIC =
  /^((?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)??\/(?:auth\/magic|join|delete-account|live|pay))\/?(?=[?#]|$)/i;
const dropQueryAndHash = (rest: string) => rest.replace(/[?#][\s\S]*$/, "");

/**
 * The path as the rule tests it, so a private page cannot count as public by how it is written:
 * repeated slashes collapse (`//pay/x`), each segment is percent-decoded once (`/%70ay/x`; a
 * malformed escape keeps the raw segment and is still tested), a decoded slash (`%2F`) splits the
 * segment, and `.` and `..` segments are resolved (`/./pay/x`, `/a/../pay/x`). The query and hash
 * are carried over untouched; a trailing slash is kept. Paths are case-sensitive in Next, so
 * `/PAY/x` is a 404 there; it is matched case-insensitively anyway (the `i` flag), the safe side.
 * A path that needs none of this comes out unchanged.
 */
function normalisePath(path: string): string {
  const cut = path.search(/[?#]/);
  const head = cut === -1 ? path : path.slice(0, cut);
  const tail = cut === -1 ? "" : path.slice(cut);
  const out: string[] = [];
  for (const raw of head.split("/")) {
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      /* a malformed escape: the raw segment is tested as it is */
    }
    for (const seg of decoded.split("/")) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") out.pop();
      else out.push(seg);
    }
  }
  const trailing = out.length > 0 && head.endsWith("/") ? "/" : "";
  return `/${out.join("/")}${trailing}${tail}`;
}

/**
 * Is this address a private one (a credential in the path, or in the query for `/auth/magic`)?
 * Same patterns as `maskPrivatePath`, so the two can never disagree. A query, a hash, a trailing
 * slash, a language prefix, repeated slashes, percent-encoded letters and dot segments do not
 * change the answer; `/check` (the form, no number) is public (`/pay` alone is the pay link's
 * fragment form since ACA-2952 u5, so private). The landing
 * loads no destination script (GA4, Meta Pixel, Google Ads, PostHog) while this is true, because
 * those libraries read the real address themselves.
 */
export function isPrivatePath(path: string): boolean {
  const p = normalisePath(path);
  return PRIVATE.test(p) || MAGIC.test(p);
}

export function maskPrivatePath(path: string): string {
  const p = normalisePath(path);
  const m = PRIVATE.exec(p);
  if (m) {
    const kind = (m[2] ?? "").toLowerCase();
    // The part after the token (a trailing slash, a further segment) is kept, re-encoded.
    return `${m[1] ?? ""}/${kind}/${ROUTES[kind]}${encodeURI(dropQueryAndHash(p.slice(m[0].length)))}`;
  }
  const g = MAGIC.exec(p);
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
