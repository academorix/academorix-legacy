/*
 * Magic-link sign-in on the phone. The app asks for the link with this callbackURL; identity
 * then emails the app link `https://academorix.com/auth/magic#token=…` (services/platform/identity
 * better-auth.ts `magicLinkURL`). iOS / Android open the app on it (associated domains /
 * verified app links), `+native-intent.tsx` routes it to `app/magic-link.tsx`, and that screen
 * completes the sign-in with the app's own bearer — the browser never holds the session.
 * `academorix://magic-link?token=…` (the site's fallback button) lands on the same screen.
 */

/** The app's URL scheme (app.json `scheme`); trusted by identity as a callback origin. */
export const APP_CALLBACK = "academorix://";
export const MAGIC_LINK_CALLBACK = "academorix://magic-link";

/**
 * `/auth/magic#token=…` (universal link; ACA-2952: the token in the fragment, behind the server flag
 * `identity.appLinksInFragment`) or an older `/auth/magic?token=…` → the app route; the site's
 * fallback button `academorix://magic-link#token=…` too. Anything else → null. The app route's own
 * param never leaves the phone: analytics sends the path only and error reports scrub navigation.
 */
export function magicLinkPathOf(path: string): string | null {
  // The site's fallback button in the fragment form (an older `?token=` form passes through as it is).
  const own = /^academorix:\/\/magic-link\/?#(.*)$/i.exec(path);
  if (own) {
    const token = new URLSearchParams(own[1]).get("token");
    return token ? `/magic-link?token=${encodeURIComponent(token)}` : "/magic-link";
  }
  // A universal link may arrive as the full URL; only https links are ours to rewrite.
  const local = path.replace(/^https:\/\/[^/]*/i, "");
  const [beforeHash = "", hash = ""] = local.split("#");
  const [pathname = "", query = ""] = beforeHash.split("?");
  if (!/^\/?(?:ar\/)?auth\/magic\/?$/.test(pathname)) return null;
  const token = new URLSearchParams(hash).get("token") ?? new URLSearchParams(query).get("token");
  return token ? `/magic-link?token=${encodeURIComponent(token)}` : "/magic-link";
}
