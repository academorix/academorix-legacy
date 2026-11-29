import { PRODUCT_PREFIX, productAreas } from "@/lib/marketing/content/product-areas";
import { PRERENDERED_LOCALES, copyLocale } from "@/lib/i18n/locale";
import { getPage } from "@/lib/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg } from "@/lib/marketing/og";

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
