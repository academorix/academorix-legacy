import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LocalizedDocPage } from "@/components/land/page-route";
import {
  INTEGRATION_DIRECTORY,
  INTEGRATION_DOC_PREFIX,
  integrationBySlug,
} from "@/components/land/sections/integrations/catalogue";
import { isLocale } from "@/lib/i18n/locale";
import { getPage } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

/**
 * One page per provider of the product's integrations catalogue (`/integrations/stripe`,
 * `/integrations/quickbooks`, …): the `page` document `integration-<slug>`.
 */
type Params = { params: Promise<{ locale: string; slug: string }> };

export function generateStaticParams() {
  return INTEGRATION_DIRECTORY.map((e) => ({ slug: e.slug }));
}

async function load(params: Params["params"]) {
  const { locale, slug } = await params;
  if (!isLocale(locale) || !integrationBySlug(slug)) notFound();
  return { locale, doc: await getPage("page", `${INTEGRATION_DOC_PREFIX}${slug}`, locale) };
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale, doc } = await load(params);
  return doc ? docMetadata(doc, { locale }) : {};
}

export default async function IntegrationPage({ params }: Params) {
  const { locale, doc } = await load(params);
  if (!doc) notFound();
  return <LocalizedDocPage doc={doc} locale={locale} />;
}
