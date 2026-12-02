import {
  PRODUCT_PREFIX,
  productAreas,
} from "@/src/constants/marketing/content/product-areas.constant";
import { PRERENDERED_LOCALES, copyLocale } from "@/src/functions/i18n/locale.function";
import { getPage } from "@/src/constants/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg } from "@/src/functions/marketing/og";

export const alt = "Academorix";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export async function generateStaticParams() {
  const out: { locale: string; slug: string }[] = [];
  for (const locale of PRERENDERED_LOCALES)
    for (const slug of await productAreas(locale)) out.push({ locale, slug });
  return out;
}

export default async function Image({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const l = copyLocale(locale);
  return renderDocOg(await getPage("page", `${PRODUCT_PREFIX}${slug}`, l), l);
}
