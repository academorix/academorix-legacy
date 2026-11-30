import { sitePage, siteText, type SiteLocale, type SitePage } from "@academorix/domain";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AcademyPage } from "@/src/components/site/page";
import { getPreview, type PreviewSite } from "@/src/functions/preview-site.function";
import { localeEnabled, pageLocales } from "@/src/functions/seo.function";
import { requestHost } from "@/src/functions/site.function";
import { httpsUrl, localeFor, pathFrom } from "@/src/functions/site-url.function";
import { pageAt } from "@/src/functions/v2-view.function";

/*
 * One page of the Website editor's draft (plan sites-builder §10): `/~preview/<token>/<path>`,
 * optionally after a language prefix, rewritten here by next.config.mjs. The page is drawn by the
 * published site's own v2 components (never a fork), whose sections carry `data-section` for the
 * bridge. None of the route's own JSON-LD (organization, breadcrumb, events) and no canonical: a
 * draft is not a page of the site (AcademyPage still writes its sections' nodes, as a published page
 * would; the page is noindex). Rendered per request; the Worker adds the R1 headers to a 200
 * (src/functions/preview.function.ts).
 */

type Props = { params: Promise<{ locale: string; token: string; path?: string[] }> };

interface Resolved {
  preview: PreviewSite;
  page: SitePage;
  locale: SiteLocale;
  fallback: SiteLocale;
}

async function resolve(params: Props["params"]): Promise<Resolved | null> {
  const { locale: segment, token, path } = await params;
  const preview = await getPreview(await requestHost(), token);
  if (!preview) return null;
  const fallback = preview.found.site.defaultLocale;
  const locale = localeFor(segment, fallback);
  const page = sitePage(preview.found.site, pathFrom(path));
  if (!locale || !page || !pageAt(preview.found.v2, page.path)) return null;
  if (!localeEnabled(preview.found.v2.locales, locale, fallback)) return null;
  return { preview, page, locale, fallback };
}

/** The tab names the draft page and the academy (the editor's frame never shows it). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await resolve(params);
  if (!r) return {};
  const title = siteText(r.page.title, r.locale, r.fallback);
  return { title: [title, r.preview.found.academy.name].filter(Boolean).join(" · ") };
}

export default async function SitePreviewPage({ params }: Props) {
  const r = await resolve(params);
  if (!r) notFound();
  const { preview, page, locale, fallback } = r;
  return (
    <AcademyPage
      fallback={fallback}
      found={preview.found}
      languages={pageLocales(page, fallback, preview.found.v2.locales)}
      ld={[]}
      live={preview.live}
      locale={locale}
      logo={httpsUrl(preview.found.academy.logoUrl)}
      now={new Date()}
      path={page.path}
      preview
    />
  );
}
