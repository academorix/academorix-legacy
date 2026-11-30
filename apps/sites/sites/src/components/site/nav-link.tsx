import Link from "next/link";
import type { AnchorHTMLAttributes, ReactNode } from "react";

/**
 * The one internal link of the academy site (soft navigation, 16 Nov 2026): the App Router's `Link`
 * with the site's rules in one place, so a click between two pages of one site swaps the page
 * without a document load (the header, fonts and theme stay, the page does not flash).
 *
 *   - It is the sites' one plain link too (ui.md "Public academy sites: library-free" and
 *     "navigation as plain links"): a `#fragment` on this page, `mailto:`, `tel:`, a download, the
 *     booking hand-off and a document load on purpose (`plain`) are drawn here as a plain `<a>`; a
 *     link that leaves the site is `ExtLink`. `packages/academorix/cli/src/core/scripts/check/check-pressables.script.mjs` names this file,
 *     `ext.tsx` and `site-button.tsx` as the sites' primitives (a raw `<a>` anywhere else fails), and
 *     `scripts/check-owner-ui.mjs` asks a `plain` internal link for its `spa: <reason>`.
 *   - Keyboard and focus: a native link (Enter follows it) with the brand's focus ring
 *     (`.ax :focus-visible`, src/styles/v3/10-brand.css). `children` is required: the link's name (the
 *     words, or an icon with `aria-label`).
 *   - Prefetch is off unless the caller asks (only the main menu does): a visit must not cost a
 *     render of every page it links to. A prefetch is a same-origin request like any other: the
 *     Worker drops the visitor's Cookie / Authorization before the app runs (src/functions/edge-request.function.ts).
 *   - The editor's preview (`/~preview/<token>/…`, links stay inside the draft) and a widget frame
 *     (a document of its own, counted by its parent page) get a plain anchor: no soft navigation there.
 */
export function SiteNavLink({
  href,
  ctx,
  plain,
  prefetch = false,
  children,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "children"> & {
  href: string;
  /** The link's name: its words, or an icon with `aria-label`. */
  children: ReactNode;
  /** The page's context, when the caller has one: the preview and a widget frame stay plain. */
  ctx?: { preview?: boolean; embed?: unknown };
  /** A plain anchor (a widget frame whose parent decides, a form inside a widget). */
  plain?: boolean;
  /** Prefetch the page when the link is in view (production only). The main menu asks; nothing else. */
  prefetch?: boolean;
}) {
  const stays = /^\/(?!\/)/.test(href);
  if (plain || ctx?.preview || ctx?.embed || !stays)
    return (
      <a {...rest} href={href}>
        {children}
      </a>
    );
  return (
    <Link {...rest} href={href} prefetch={prefetch}>
      {children}
    </Link>
  );
}
