import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";

import "@/styles/site.css";

import { siteIcon } from "@/lib/seo";
import { currentSite, type PublicSite } from "@/lib/site";
import { dirFor, httpsUrl, localeFor, safeColor } from "@/lib/site-url";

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
  const style = brand ? ({ "--brand": brand } as CSSProperties) : undefined;
  return (
    <html dir={dirFor(locale)} lang={locale} style={style}>
      <body>{children}</body>
    </html>
  );
}
