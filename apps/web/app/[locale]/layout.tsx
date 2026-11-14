import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import "@/styles/globals.css";

import { RootShell } from "@/components/land/shell/root-shell";
import { LOCALES, isLocale } from "@/lib/i18n/locale";
import { siteMetadata, siteViewport } from "@/lib/marketing/seo";

/** The one root layout: a static `<html lang dir>` per locale; any other segment is a 404. */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export const dynamicParams = false;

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
