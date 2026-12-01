import type { PublicSiteDocument, PublicSitePage, SiteLocale } from "@academorix/domain";

import type { PublicSite } from "@/src/functions/site.function";
import { httpsUrl, localizeHref } from "@/src/functions/site-url.function";
import { notFoundLanguages } from "@/src/functions/v2-view.function";

import { ctxWords, type SiteCtx } from "./ctx";
import { SiteFooter, SiteHeader, SkipLink } from "./frame";
import { Illustration } from "./media";
import { SiteNavLink } from "./kit";

/*
 * A missing page of a revamped academy site (canvas SiteStates "Page not found"): the academy's
 * own frame around the brand drawing (`error`, decorative; ui.md "Full-page states always carry a
 * brand illustration"), one line and a way home, in the visited language. Still a 404; never indexed.
 */
export function AcademyNotFound({
  found,
  locale,
  now,
}: {
  found: PublicSite & { v2: PublicSiteDocument };
  locale: SiteLocale;
  /** The moment this page is rendered on the server (the footer's year): the caller reads it once. */
  now: Date;
}) {
  const doc = found.v2;
  const fallback = doc.defaultLocale;
  const { labels, ...rest } = ctxWords(found, locale);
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
    ...rest,
    live: null,
    now,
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
            <Illustration className="st-state-art" name="error" />
            <h1 className="st-h1">{labels.notFoundTitle}</h1>
            <p className="st-body st-muted">{labels.notFoundBody}</p>
            <SiteNavLink ctx={ctx} className="st-btn" href={localizeHref("/", locale, fallback)}>
              {labels.notFoundHome}
            </SiteNavLink>
          </div>
        </div>
      </main>
      <SiteFooter ctx={ctx} />
    </>
  );
}
