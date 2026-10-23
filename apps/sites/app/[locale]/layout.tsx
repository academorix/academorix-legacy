import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";

import "@/styles/site.css";

import { currentSite } from "@/lib/site";
import { dirFor, httpsUrl, localeFor, safeColor } from "@/lib/site-url";

/** The one root layout: `<html lang dir>` in the visited language, the academy's brand colour. */
type Props = { children: ReactNode; params: Promise<{ locale: string }> };

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

export async function generateMetadata(): Promise<Metadata> {
  const found = await currentSite();
  const icon = httpsUrl(found?.academy.theme?.favicon ?? null);
  return icon ? { icons: { icon } } : {};
}

export default async function SiteRootLayout({ children, params }: Props) {
  const { locale: segment } = await params;
  const found = await currentSite();
  const locale = found ? localeFor(segment, found.site.defaultLocale) : null;
  if (!found || !locale) notFound();
  const brand = safeColor(found.academy.theme?.primary) ?? safeColor(found.academy.brandColor);
  const style = brand ? ({ "--brand": brand } as CSSProperties) : undefined;
  return (
    <html dir={dirFor(locale)} lang={locale} style={style}>
      <body>{children}</body>
    </html>
  );
}
