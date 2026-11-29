import NextLink from "next/link";
import type { ComponentProps } from "react";

import { PAGE_NAV_TYPES } from "../shell/page-nav-types";

/**
 * `next/link` for every link of the site that opens another page of it (ui.md 5g.3 "Landing
 * navigation"). It names the navigation as a page change (`transitionTypes`), which is what lets the
 * main content cross-fade (shell/page-nav.tsx `PageTransition`); a Back or Forward carries no type
 * and swaps the page at once. Import it as `Link`; never `next/link` directly in a component.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink transitionTypes={PAGE_NAV_TYPES} {...props} />;
}
