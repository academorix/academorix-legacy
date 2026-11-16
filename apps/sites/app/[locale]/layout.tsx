import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";

import "@/styles/fonts.css";
import "@/styles/site.css";

import { brandColors } from "@/lib/color";
import { requestState } from "@/lib/request-state";
import { appleBanner } from "@/lib/app-links";
import { siteIcon, siteOrigin } from "@/lib/seo";
import { currentSite, type PublicSite } from "@/lib/site";
import { dirFor, httpsUrl, localeFor, safeColor } from "@/lib/site-url";
import { THEME_SCRIPT, siteTheme, themeSwitchOn } from "@/lib/site-theme";

/**
 * The redesigned site's stylesheet (a static file built by scripts/build-css.mjs from styles/v3;
 * bump `v` when it changes). The name stays V2_: it draws documents of schema 2.
 */
const V2_STYLESHEET = "/v3/site.css?v=1";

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
    // A page of the site's own sets its address as the app's argument; here the site's home.
    ...(found ? appleBanner(found.v2?.app, `${siteOrigin(found.primaryHost)}/`) : {}),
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
  // The redesigned site: its own static stylesheet and fonts (public/v3), linked only here, so a
  // classic document does not change at all (plan sites-builder §11).
  if (found.v2) {
    // The revamped site (sites revamp, 14 Nov 2026): the kit's classes and the academy's colours
    // as `--tenant-*` on <html> (lib/site-theme.ts); lang and dir on <body> too, so the kit's
    // `.ax [lang]` / `.ax [dir]` rules reach the page.
    const theme = siteTheme({
      primary: found.academy.theme?.primary,
      brandColor: found.academy.brandColor,
      radius: found.academy.theme?.radius,
      design: found.v2.design,
    });
    const switchOn = themeSwitchOn(found.v2.design);
    return (
      <html
        className={theme.htmlClass}
        data-mode={found.v2.design.mode}
        data-preset={found.v2.design.preset}
        data-site="v2"
        data-theme-switch={switchOn ? "on" : undefined}
        dir={dirFor(locale)}
        lang={locale}
        style={theme.style}
        suppressHydrationWarning
      >
        {switchOn ? (
          <head>
            {/* The visitor's own choice (localStorage), applied before first paint. */}
            <script>{THEME_SCRIPT}</script>
          </head>
        ) : null}
        <body className={theme.bodyClass} dir={dirFor(locale)} lang={locale}>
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
