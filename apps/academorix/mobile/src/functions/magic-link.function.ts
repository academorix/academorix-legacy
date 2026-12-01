/*
 * Magic-link sign-in on the phone. The app asks for the link with this callbackURL; identity
 * then emails the app link `https://academorix.com/auth/magic?token=…` (services/platform/identity/accounts
 * better-auth.ts `magicLinkURL`). iOS / Android open the app on it (associated domains /
 * verified app links), `+native-intent.tsx` routes it to `src/app/magic-link.tsx`, and that screen
 * completes the sign-in with the app's own bearer — the browser never holds the session.
 * `academorix://magic-link?token=…` (the site's fallback button) lands on the same screen.
 */

/** The app's URL scheme (app.json `scheme`); trusted by identity as a callback origin. */
export const APP_CALLBACK = "academorix://";
export const MAGIC_LINK_CALLBACK = "academorix://magic-link";

/** `/auth/magic?token=…` (universal link path) → the app route; anything else → null. */
export function magicLinkPathOf(path: string): string | null {
  // A universal link may arrive as the full URL; only https links are ours to rewrite.
  const local = path.replace(/^https:\/\/[^/]*/i, "");
  const [pathname = "", query = ""] = local.split("#")[0]!.split("?");
  if (!/^\/?(?:ar\/)?auth\/magic\/?$/.test(pathname)) return null;
  const token = new URLSearchParams(query).get("token");
  return token ? `/magic-link?token=${encodeURIComponent(token)}` : "/magic-link";
}
