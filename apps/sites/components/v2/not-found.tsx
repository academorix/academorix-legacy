import type { PublicSiteDocument, PublicSitePage, SiteLocale } from "@academorix/domain";

import { LABELS } from "@/lib/labels";
import type { PublicSite } from "@/lib/site";
import { httpsUrl, localizeHref } from "@/lib/site-url";
import { V2_LABELS } from "@/lib/v2-labels";
import { notFoundLanguages } from "@/lib/v2-view";

import { V2Footer, V2Header, type V2Ctx } from "./site";

/*
 * "Page not found" on a redesigned academy site (approved 2026-11-12): the academy's own frame
 * (announcement, header, footer; the layout already set its fonts, mode and colours) around one
 * line and a link home, in the visited language. The answer stays a 404: Next's boundary
 * (`app/[locale]/not-found.tsx`) and the Worker's server-rendered view both draw this. No live
 * data and no JSON-LD: a miss is never indexed. A classic site keeps `components/not-found.tsx`.
 */
export function V2NotFound({
  found,
  locale,
}: {
  found: PublicSite & { v2: PublicSiteDocument };
  locale: SiteLocale;
}) {
  const doc = found.v2;
  const fallback = doc.defaultLocale;
  const labels = LABELS[locale];
  // Not a page of the site: a stand-in at the home path, so the language links lead home.
  const page: PublicSitePage = {
    id: "not-found",
    path: "/",
    title: { [locale]: labels.notFoundTitle },
    sections: [],
  };
  const ctx: V2Ctx = {
    doc,
    page,
    locale,
    fallback,
    labels,
    v2: V2_LABELS[locale],
    live: null,
    now: new Date(),
    academy: { name: found.academy.name, logo: httpsUrl(found.academy.logoUrl) },
    missing: true,
  };
  const languages = notFoundLanguages(doc, fallback);
  const home = localizeHref("/", locale, fallback);
  return (
    <>
      <a className="v2-skip" href="#content">
        {labels.skip}
      </a>
      <V2Header ctx={ctx} otherLocale={languages.find((l) => l !== locale) ?? null} />
      <main className="v2-not-found" id="content">
        <div className="v2-wrap">
          <h1 className="v2-h">{labels.notFoundTitle}</h1>
          <p className="v2-muted">{labels.notFoundBody}</p>
          <a className="v2-btn v2-btn--brand" href={home}>
            {labels.notFoundHome}
          </a>
        </div>
      </main>
      <V2Footer ctx={ctx} languages={languages} />
    </>
  );
}
