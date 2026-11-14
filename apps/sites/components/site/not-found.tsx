import type { PublicSiteDocument, PublicSitePage, SiteLocale } from "@academorix/domain";

import { LABELS } from "@/lib/labels";
import type { PublicSite } from "@/lib/site";
import { FRAME } from "@/lib/strings/frame";
import { httpsUrl, localizeHref } from "@/lib/site-url";
import { V2_LABELS } from "@/lib/v2-labels";
import { notFoundLanguages } from "@/lib/v2-view";

import type { SiteCtx } from "./ctx";
import { SiteFooter, SiteHeader, SkipLink } from "./frame";

/*
 * A missing page of a revamped academy site (canvas SiteStates "Page not found"): the academy's
 * own frame around one line and a way home, in the visited language. Still a 404; never indexed.
 */
export function AcademyNotFound({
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
  const ctx: SiteCtx = {
    doc,
    page,
    locale,
    fallback,
    languages: notFoundLanguages(doc, fallback),
    labels,
    v2: V2_LABELS[locale],
    frame: FRAME[locale],
    live: null,
    now: new Date(),
    academy: { name: found.academy.name, logo: httpsUrl(found.academy.logoUrl) },
    path: "/",
    missing: true,
  };
  return (
    <>
      <SkipLink ctx={ctx} />
      <SiteHeader ctx={ctx} />
      <main className="st-main" id="content" tabIndex={-1}>
        <div className="st-wrap">
          <div className="st-state">
            <span aria-hidden="true" className="st-state-mark">
              <i />
              <i />
              <i />
            </span>
            <h1 className="st-h1">{labels.notFoundTitle}</h1>
            <p className="st-body st-muted">{labels.notFoundBody}</p>
            <a className="st-btn" href={localizeHref("/", locale, fallback)}>
              {labels.notFoundHome}
            </a>
          </div>
        </div>
      </main>
      <SiteFooter ctx={ctx} />
    </>
  );
}
