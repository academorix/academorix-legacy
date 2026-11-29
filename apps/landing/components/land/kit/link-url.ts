/**
 * Which links leave the site (PAGE-TYPES section 22, "A link that leaves the site says so").
 * Pure functions, no React: `link.tsx` draws the link, this file decides.
 *
 * A link is external when it is an absolute http(s) URL (or protocol-relative `//host`) whose host
 * is not the marketing site's own. A subdomain is another site: `console.academorix.com` (the sign-in
 * app), `status.academorix.com`, `help.academorix.com`, the developer docs host. `mailto:` and
 * `tel:` are not external (they open the person's own app, not a page); a path, a `#anchor` and a
 * `?query` are on the site.
 */

/** The marketing site's own hosts. `link.tsx` adds the host of `NEXT_PUBLIC_SITE_URL`. */
export const OWN_HOSTS: readonly string[] = ["academorix.com", "www.academorix.com"];

function hostOf(href: string): string | null {
  const url = href.trim();
  const abs = url.startsWith("//") ? `https:${url}` : url;
  if (!/^https?:\/\//i.test(abs)) return null;
  try {
    return new URL(abs).host.toLowerCase();
  } catch {
    // An absolute URL that does not parse is not ours: treat it as leaving the site.
    return "";
  }
}

/** True when `href` leaves the site: it opens in a new tab and carries the external mark. */
export function isExternal(href: string, ownHosts: readonly string[] = OWN_HOSTS): boolean {
  const host = hostOf(href);
  if (host === null) return false;
  return !ownHosts.includes(host);
}

/** `mailto:`, `tel:` and `sms:` open the person's own app: a plain `<a>`, no mark, no new tab. */
export function isAppScheme(href: string): boolean {
  return /^(mailto|tel|sms):/i.test(href.trim());
}

/**
 * The on-site path of an absolute link to the site's own host (`https://academorix.com/pricing#x`
 * gives `/pricing#x`), so it navigates in place; any other `href` is returned as it is.
 */
export function internalHref(href: string, ownHosts: readonly string[] = OWN_HOSTS): string {
  const host = hostOf(href);
  if (host === null || !ownHosts.includes(host)) return href;
  const url = new URL(href.trim().startsWith("//") ? `https:${href.trim()}` : href.trim());
  return `${url.pathname}${url.search}${url.hash}` || "/";
}
