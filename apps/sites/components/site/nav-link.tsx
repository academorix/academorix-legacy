import Link from "next/link";
import type { AnchorHTMLAttributes } from "react";

/**
 * The one internal link of the academy site (soft navigation, 16 Nov 2026): the App Router's `Link`
 * with the site's rules in one place, so a click between two pages of one site swaps the page
 * without a document load (the header, fonts and theme stay, the page does not flash).
 *
 *   - It is for a link to another PAGE of this site (`/programmes`, `/ar/news?topic=x#more`). A
 *     `#fragment` on this page, `mailto:`, `tel:`, a download, the booking hand-off and anything that
 *     leaves the site stay plain anchors (or `ExtLink`); `scripts/check-owner-ui.mjs` fails the lint
 *     on a plain internal `<a href>` in JSX.
 *   - Prefetch is off unless the caller asks (only the main menu does): a visit must not cost a
 *     render of every page it links to. A prefetch is a same-origin request like any other: the
 *     Worker drops the visitor's Cookie / Authorization before the app runs (lib/edge-request.ts).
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
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target"> & {
  href: string;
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
