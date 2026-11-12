import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";

import "@/styles/fonts.css";
import "@/styles/site.css";

import { brandColors, darkFill } from "@/lib/color";
import { PREVIEW_BRIDGE } from "@/lib/preview";
import { getPreview, type PreviewSite } from "@/lib/preview-site";
import { requestHost } from "@/lib/site";
import { dirFor, localeFor, safeColor } from "@/lib/site-url";
import { radiusStep } from "@/lib/v2-view";

/*
 * The root layout of the Website editor's preview (plan sites-builder §10). Reached only through
 * the rewrite of `/~preview/<token>/…` (next.config.mjs); a direct visit to this folder's own
 * address is an ordinary site path. It draws the draft exactly as `app/[locale]/layout.tsx` draws a
 * published v2 site (same `<html>` attributes, stylesheet and brand colours), plus the console
 * origin the bridge talks to and the bridge itself. An unknown token is a 404 before anything of
 * the academy is drawn.
 */

/** = V2_STYLESHEET in app/[locale]/layout.tsx (scripts/site-preview.test.mjs keeps them equal). */
const V2_STYLESHEET = "/v2/site.css?v=4";

type Props = { children: ReactNode; params: Promise<{ locale: string; token: string }> };

/** A draft is never listed, whatever the environment (the Worker sends X-Robots-Tag too). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

/** The academy's brand colour as the published layout reads it. */
const brandOf = ({ found }: PreviewSite): string | null =>
  safeColor(found.academy.theme?.primary) ?? safeColor(found.academy.brandColor);

/**
 * The brand custom properties of the published v2 `<html>`. From the academy's live theme, as
 * `/sites/preview` answers it (with the member's staged Brand-tab theme laid over it, only for what they may publish; plan §7.2).
 */
function brandStyle(preview: PreviewSite): CSSProperties | undefined {
  const brand = brandOf(preview);
  if (!brand) return undefined;
  const derived = brandColors(brand);
  const fill = darkFill(brand);
  return {
    "--brand": brand,
    ...(derived
      ? {
          "--link-light": derived.linkLight,
          "--accent-dark": derived.accentDark,
          "--on-brand": derived.onBrand,
          "--on-accent-dark": derived.onAccentDark,
        }
      : {}),
    ...(fill ? { "--v2-fill-dark": fill } : {}),
  } as CSSProperties;
}

export default async function SitePreviewLayout({ children, params }: Props) {
  const { locale: segment, token } = await params;
  const preview = await getPreview(await requestHost(), token);
  const locale = preview ? localeFor(segment, preview.found.site.defaultLocale) : null;
  if (!preview || !locale) notFound();
  const { v2, academy } = preview.found;
  const radius = radiusStep(academy.theme?.radius);
  return (
    <html
      data-console-origin={preview.consoleOrigin}
      data-mode={v2.design.mode}
      data-preset={v2.design.preset}
      data-preview=""
      data-radius={radius ?? undefined}
      data-site="v2"
      dir={dirFor(locale)}
      lang={locale}
      style={brandStyle(preview)}
    >
      <body>
        <link href={V2_STYLESHEET} precedence="default" rel="stylesheet" />
        {children}
        {/* Same-origin and static (script-src 'self'): no inline script, nothing from content. */}
        <script defer src={PREVIEW_BRIDGE} />
      </body>
    </html>
  );
}
