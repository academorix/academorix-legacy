/** Shared helpers for the header, mobile menu and footer. */
export const linkFocus =
  "rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** True when `href` is the current page or an ancestor of it. Hash and external links never are. */
export function isActiveHref(pathname: string, href: string): boolean {
  if (href.includes("#") || /^https?:/.test(href)) return false;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
