import {
  INTEGRATION_DIRECTORY,
  INTEGRATION_DOC_PREFIX,
} from "@/src/components/land/sections/integrations/catalogue";
import { PRERENDERED_LOCALES, copyLocale } from "@/src/functions/i18n/locale.function";
import { getPage } from "@/src/constants/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg } from "@/src/functions/marketing/og";

export const alt = "Academorix";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export function generateStaticParams() {
  return PRERENDERED_LOCALES.flatMap((locale) =>
    INTEGRATION_DIRECTORY.map((e) => ({ locale, slug: e.slug })),
  );
}

export default async function Image({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const l = copyLocale(locale);
  return renderDocOg(await getPage("page", `${INTEGRATION_DOC_PREFIX}${slug}`, l), l);
}
