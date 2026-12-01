import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import "@/src/styles/globals.css";

import { RootShell } from "@/src/components/land/shell/root-shell";
import { PRERENDERED_LOCALES, isLocale } from "@/src/functions/i18n/locale.function";
import { siteMetadata, siteViewport } from "@/src/functions/marketing/seo.function";

/**
 * The one root layout: `<html lang dir>` per locale; any segment that is not one of the fifteen
 * languages is a 404 (`isLocale`). Only English, Arabic and Russian are generated at build time;
 * the other twelve languages render on demand and are cached (`dynamicParams`), so the build and the
 * Worker bundle do not grow with them.
 */
export function generateStaticParams() {
  return PRERENDERED_LOCALES.map((locale) => ({ locale }));
}

export const dynamicParams = true;

type Props = { children: ReactNode; params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return siteMetadata(locale);
}

export const viewport: Viewport = siteViewport;

export default async function LocaleRootLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <RootShell locale={locale}>{children}</RootShell>;
}
