import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MotionCatalogue } from "@/src/components/land/internal/motion-catalogue";
import { isLocale } from "@/src/functions/i18n/locale.function";
import { motionCatalogueCopy } from "@/src/constants/marketing/content/motion-catalogue.constant";

/**
 * The internal motion catalogue (ACA-2385 part B, ui.md 5g.11 "Catalogue"): every motion pattern of
 * the landing, live, with its tokens. For the team: noindex, nofollow, and in no sitemap (the
 * sitemap lists content documents only) or menu. /internal/motion, /ar/internal/motion.
 */
type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = motionCatalogueCopy(locale);
  return {
    title: copy.title,
    description: copy.lede,
    robots: { index: false, follow: false },
  };
}

export default async function MotionCataloguePage({ params }: Props) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <MotionCatalogue copy={motionCatalogueCopy(locale)} locale={locale} />;
}
