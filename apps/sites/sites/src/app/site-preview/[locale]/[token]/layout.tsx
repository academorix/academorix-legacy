import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import "@/src/styles/fonts.css";
import "@/src/styles/site.css";

import { PrefsSheet } from "@/src/components/site/prefs-sheet";
import { PREVIEW_BRIDGE } from "@/src/functions/preview.function";
import { getPreview } from "@/src/functions/preview-site.function";
import { requestHost } from "@/src/functions/site.function";
import { siteTheme } from "@/src/functions/site-theme.function";
import { dirFor, localeFor } from "@/src/functions/site-url.function";

/*
 * The root layout of the Website editor's preview (plan sites-builder §10). Reached only through
 * the rewrite of `/~preview/<token>/…` (next.config.mjs); a direct visit to this folder's own
 * address is an ordinary site path. It draws the draft exactly as `src/app/[locale]/layout.tsx` draws a
 * published v2 site (same `<html>` attributes, stylesheet and brand colours), plus the console
 * origin the bridge talks to and the bridge itself. An unknown token is a 404 before anything of
 * the academy is drawn.
 */

/** = V2_STYLESHEET in src/app/[locale]/layout.tsx (scripts/__tests__/site-preview.test.mjs keeps them equal). */
const V2_STYLESHEET = "/v3/site.css?v=1";

type Props = { children: ReactNode; params: Promise<{ locale: string; token: string }> };

/**
 * A draft is never listed, whatever the environment (the Worker sends X-Robots-Tag too), and its
 * address (a capability URL, ACA-2952) never leaves in a Referer (the Worker sends the header too).
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

export default async function SitePreviewLayout({ children, params }: Props) {
  const { locale: segment, token } = await params;
  const preview = await getPreview(await requestHost(), token);
  const locale = preview ? localeFor(segment, preview.found.site.defaultLocale) : null;
  if (!preview || !locale) notFound();
  const { v2, academy } = preview.found;
  // The academy's live theme as `/sites/preview` answers it (the member's staged Brand-tab theme
  // laid over it, only for what they may publish; plan §7.2), drawn as the published layout does.
  const theme = siteTheme({
    primary: academy.theme?.primary,
    brandColor: academy.brandColor,
    radius: academy.theme?.radius,
    design: v2.design,
  });
  return (
    <html
      className={theme.htmlClass}
      data-console-origin={preview.consoleOrigin}
      data-mode={v2.design.mode}
      data-preset={v2.design.preset}
      data-preview=""
      data-site="v2"
      dir={dirFor(locale)}
      lang={locale}
      style={theme.style}
    >
      <body className={theme.bodyClass} dir={dirFor(locale)} lang={locale}>
        <link href={V2_STYLESHEET} precedence="default" rel="stylesheet" />
        <PrefsSheet />
        {children}
        {/* Same-origin and static (script-src 'self'): no inline script, nothing from content. */}
        <script defer src={PREVIEW_BRIDGE} />
      </body>
    </html>
  );
}
