import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { PrefsSheet } from "@/src/components/site/prefs-sheet";
import {
  EMBED_FRAME_SCRIPT,
  isEmbedWidget,
  refererOrigin,
  widgetsOn,
} from "@/src/functions/embed.function";
import { firstPaintFonts, scriptSheetHref } from "@/src/functions/locales.function";
import { currentSite } from "@/src/functions/site.function";
import { dirFor, localeFor } from "@/src/functions/site-url.function";

/*
 * The root layout of a widget frame (study 03-embed-widgets §7). Reached only through the rewrite
 * of `/~embed/<widget>` (next.config.mjs); a direct visit to this folder's own address is an
 * ordinary site path. Off (a 404) unless `SITES_WIDGETS=on`, so production does not change.
 *
 * `<html>` carries the parent origin the frame may talk to (frame.js posts only there): the
 * embedding page's origin from the `Referer`. The Worker opens `frame-ancestors` to it alone, and
 * only when the publishable key's allowed sites, the console origin or the local framing mode
 * allow it (src/functions/embed.function.ts `mayFrame`); anywhere else the frame is refused by the browser. Only the revamped stylesheet is linked (not
 * the classic one, which paints the page and declares a colour scheme): the frame stays
 * see-through on the host page, as a frame whose scheme differs from its parent's is painted opaque.
 *
 * Colour scheme (16 Nov 2026): the frame document declares one, and it is the widget's own mode
 * (`theme=` of the address, which frame.js changes live on the root's `data-embed-theme`): `light dark`
 * for the visitor's setting, `light` or `dark` when the host asked for one. Without a declaration the
 * browser paints an opaque white canvas under a dark widget (a white ring around it in an iframe);
 * with one that matches the widget, the canvas is the widget's own, and a host page of the same scheme
 * sees the frame through. The language's script sheet and first-paint fonts load as on the site.
 */

/** = V2_STYLESHEET in src/app/[locale]/layout.tsx (scripts/__tests__/site-embed.test.mjs keeps them equal). */
const V2_STYLESHEET = "/v3/site.css?v=1";

type Props = { children: ReactNode; params: Promise<{ locale: string; widget: string }> };

/** A widget frame is never listed (the Worker sends X-Robots-Tag too). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

/**
 * The widget's mode decides the frame's colour scheme: the root follows the theme the frame was asked
 * for. Static text (no content in it), so the Worker's CSP allows it as it allows the brand colour.
 */
const SCHEME = `html[data-embed]{color-scheme:light dark}html[data-embed]:has([data-embed-theme="light"]){color-scheme:light}html[data-embed]:has([data-embed-theme="dark"]){color-scheme:dark}`;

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
        <PrefsSheet />
        {scriptSheetHref(locale) ? (
          <link href={scriptSheetHref(locale)!} precedence="default" rel="stylesheet" />
        ) : null}
        {firstPaintFonts(locale).map((file) => (
          <link
            as="font"
            crossOrigin="anonymous"
            href={`/v3/fonts/${file}.woff2`}
            key={file}
            rel="preload"
            type="font/woff2"
          />
        ))}
        <style>{SCHEME}</style>
        {children}
        {/* Same-origin and static (script-src 'self'): no inline script, nothing from content. */}
        <script defer src={EMBED_FRAME_SCRIPT} />
      </body>
    </html>
  );
}
