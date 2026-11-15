import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { EMBED_FRAME_SCRIPT, isEmbedWidget, refererOrigin, widgetsOn } from "@/lib/embed";
import { currentSite } from "@/lib/site";
import { dirFor, localeFor } from "@/lib/site-url";

/*
 * The root layout of a widget frame (study 03-embed-widgets §7). Reached only through the rewrite
 * of `/~embed/<widget>` (next.config.mjs); a direct visit to this folder's own address is an
 * ordinary site path. Off (a 404) unless `SITES_WIDGETS=on`, so production does not change.
 *
 * `<html>` carries the parent origin the frame may talk to (frame.js posts only there): the
 * embedding page's origin from the `Referer`. The Worker opens `frame-ancestors` to it alone, and
 * only when the publishable key's allowed sites, the console origin or the local framing mode
 * allow it (lib/embed.ts `mayFrame`); anywhere else the frame is refused by the browser. Only the revamped stylesheet is linked (not
 * the classic one, which paints the page and declares a colour scheme): the frame stays
 * see-through on the host page, as a frame whose scheme differs from its parent's is painted opaque.
 */

/** = V2_STYLESHEET in app/[locale]/layout.tsx (scripts/site-embed.test.mjs keeps them equal). */
const V2_STYLESHEET = "/v3/site.css?v=1";

type Props = { children: ReactNode; params: Promise<{ locale: string; widget: string }> };

/** A widget frame is never listed (the Worker sends X-Robots-Tag too). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function EmbedLayout({ children, params }: Props) {
  if (!widgetsOn(process.env.SITES_WIDGETS)) notFound();
  const { locale: segment, widget } = await params;
  if (!isEmbedWidget(widget)) notFound();
  const found = await currentSite();
  if (!found?.v2) notFound();
  const asked = localeFor(segment, found.v2.defaultLocale);
  if (!asked) notFound();
  const locale = found.v2.locales.includes(asked) ? asked : found.v2.defaultLocale;
  const parent = refererOrigin((await headers()).get("referer"));
  return (
    <html data-embed="" data-parent-origin={parent ?? undefined} dir={dirFor(locale)} lang={locale}>
      <body className="st-embed" dir={dirFor(locale)} lang={locale}>
        <link href={V2_STYLESHEET} precedence="default" rel="stylesheet" />
        {children}
        {/* Same-origin and static (script-src 'self'): no inline script, nothing from content. */}
        <script defer src={EMBED_FRAME_SCRIPT} />
      </body>
    </html>
  );
}
