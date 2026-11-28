import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";

import "@/styles/fonts.css";
import "@/styles/site.css";

import { brandColors, darkFill } from "@/lib/color";
import { requestState } from "@/lib/request-state";
import { siteIcon } from "@/lib/seo";
import { currentSite, type PublicSite } from "@/lib/site";
import { dirFor, httpsUrl, localeFor, safeColor } from "@/lib/site-url";
import { radiusStep } from "@/lib/v2-view";

/** The redesigned site's stylesheet (a static file; bump `v` when it changes). */
const V2_STYLESHEET = "/v2/site.css?v=4";

/** The one root layout: `<html lang dir>` in the visited language, the academy's brand colour. */
type Props = { children: ReactNode; params: Promise<{ locale: string }> };

/** The academy's brand colour, checked safe for CSS; null when it set none we can use. */
const brandOf = (found: PublicSite | null): string | null =>
  safeColor(found?.academy.theme?.primary) ?? safeColor(found?.academy.brandColor);

/** `theme-color` is the academy's brand colour (the browser bar matches the site). */
export async function generateViewport(): Promise<Viewport> {
  const brand = brandOf(await currentSite());
  return {
    width: "device-width",
    initialScale: 1,
    colorScheme: "light dark",
    ...(brand ? { themeColor: brand } : {}),
  };
}

/** Always an icon: the academy's favicon, else its logo, else the neutral default. */
export async function generateMetadata(): Promise<Metadata> {
  const found = await currentSite();
  return {
    icons: {
      icon: siteIcon(
        httpsUrl(found?.academy.theme?.favicon ?? null),
        httpsUrl(found?.academy.logoUrl ?? null),
      ),
    },
  };
}

export default async function SiteRootLayout({ children, params }: Props) {
  const { locale: segment } = await params;
  const found = await currentSite();
  const locale = found ? localeFor(segment, found.site.defaultLocale) : null;
  if (!found || !locale) notFound();
  const brand = brandOf(found);
  // The brand colour plus the readable link / button colours derived from it (lib/color.ts).
  const derived = brandColors(brand);
  const style = brand
    ? ({
        "--brand": brand,
        ...(derived
          ? {
              "--link-light": derived.linkLight,
              "--accent-dark": derived.accentDark,
              "--on-brand": derived.onBrand,
              "--on-accent-dark": derived.onAccentDark,
            }
          : {}),
      } as CSSProperties)
    : undefined;
  // The not-found page has no params of its own: it reads the visited language from here.
  requestState().locale = locale;
  // The redesigned site: its own static stylesheet and fonts (public/v2), linked only here, so a
  // classic document does not change at all (plan sites-builder §11).
  if (found.v2) {
    // Its design values come from the brand theme (plan §7.3): the light brand fill its controls
    // take on dark grounds (lib/color.ts, AA-checked) and the mark's corners from `theme.radius`.
    const fill = darkFill(brand);
    return (
      <html
        data-mode={found.v2.design.mode}
        data-preset={found.v2.design.preset}
        data-radius={radiusStep(found.academy.theme?.radius) ?? undefined}
        data-site="v2"
        dir={dirFor(locale)}
        lang={locale}
        style={fill ? ({ ...style, "--v2-fill-dark": fill } as CSSProperties) : style}
      >
        <body>
          <link href={V2_STYLESHEET} precedence="default" rel="stylesheet" />
          {children}
        </body>
      </html>
    );
  }
  return (
    <html dir={dirFor(locale)} lang={locale} style={style}>
      <body>{children}</body>
    </html>
  );
}
