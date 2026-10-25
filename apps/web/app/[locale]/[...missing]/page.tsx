import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DEFAULT_LOCALE, isLocale } from "@/lib/i18n/locale";
import { notFoundMetadata } from "@/lib/marketing/seo";

type Props = { params: Promise<{ locale: string }> };

/** "This page is off the pitch | Academorix" in the locale, instead of the home page's title. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return notFoundMetadata(isLocale(locale) ? locale : DEFAULT_LOCALE);
}

/** Any path no route matches renders this locale's 404 (`../not-found.tsx`), inside its layout. */
export default function Missing() {
  notFound();
}
