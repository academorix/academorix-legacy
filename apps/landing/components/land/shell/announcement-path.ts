/**
 * The path rules of the announcement bar, kept apart from the client component so a node test can
 * read them. A path here is a site path as the backend matches it: no language prefix, no query or
 * hash, no trailing slash.
 */

/** The page's path as the backend matches it: no language prefix, no trailing slash. */
export const pageOf = (pathname: string | null): string =>
  (pathname ?? "/").replace(/^\/(ar|ru|en)(?=\/|$)/, "").replace(/\/$/, "") || "/";

/** The site path a bar's link points at, or null for an external or unreadable address. */
export function linkPath(href: string): string | null {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  return pageOf(href.split(/[?#]/)[0] ?? "");
}

/**
 * A bar never shows on the page its own link points at: its one action would lead nowhere (the
 * founding bar on `/founding`). Holds for every promotion and in every language.
 */
export const linksToPage = (path: string, href: string): boolean => linkPath(href) === path;
