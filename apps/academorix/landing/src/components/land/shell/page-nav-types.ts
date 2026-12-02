/**
 * The transition type of a page change on the site (ui.md 5g.3 "Landing navigation"): a link to
 * another page adds it (kit/page-link.tsx, the router's `navigate` in src/app/providers.tsx), and only a
 * navigation that carries it cross-fades the main content (page-nav.tsx `PageTransition`).
 */
export const PAGE_NAV = "ld-page";

/** `transitionTypes` for `next/link` and `router.push`. */
export const PAGE_NAV_TYPES = [PAGE_NAV];
