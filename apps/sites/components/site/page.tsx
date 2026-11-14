import type { PublicSiteDocument, SiteLiveData, SiteLocale, SiteText } from "@academorix/domain";
import type { ReactNode } from "react";

import { LABELS } from "@/lib/labels";
import { ldJson, organizationId } from "@/lib/ld";
import { siteOrigin } from "@/lib/seo";
import { httpsUrl } from "@/lib/site-url";
import type { PublicSite } from "@/lib/site";
import { FRAME } from "@/lib/strings/frame";
import { V2_LABELS } from "@/lib/v2-labels";
import { coursesLd, faqLd, liveItems, pageAt, placesLd, tx } from "@/lib/v2-view";

import type { SiteCtx } from "./ctx";
import { Announcement, SiteFooter, SiteHeader, SkipLink } from "./frame";
import { SiteSection } from "./sections";

/*
 * One page of a revamped academy site (sites revamp, 14 Nov 2026; replaces the Stage 1 V2Page with
 * the same inputs). The route (`app/[locale]/[[...path]]/page.tsx`) resolves the host, the
 * language and the page exactly as before and hands over here when the API answered
 * `renderer: "v2"`. `ld` is the route's own JSON-LD (organization, breadcrumb, typed events); this
 * adds the nodes of the live sections, built from real published data only.
 */
export function AcademyPage(props: {
  found: PublicSite & { v2: PublicSiteDocument };
  path: string;
  locale: SiteLocale;
  fallback: SiteLocale;
  languages: SiteLocale[];
  live: SiteLiveData | null;
  logo: string | null;
  now: Date;
  ld: object[];
  preview?: boolean;
}) {
  const { found, locale, fallback } = props;
  const doc = found.v2;
  const page = pageAt(doc, props.path);
  if (!page) return null;
  const ctx: SiteCtx = {
    doc,
    page,
    locale,
    fallback,
    languages: props.languages,
    labels: LABELS[locale],
    v2: V2_LABELS[locale],
    frame: FRAME[locale],
    live: props.live,
    now: props.now,
    academy: { name: found.academy.name, logo: props.logo },
    path: page.path,
    preview: props.preview,
  };
  const origin = siteOrigin(found.primaryHost);
  const org = { id: organizationId(origin), name: found.academy.name, url: `${origin}/` };
  const tt = (v: Parameters<typeof tx>[0]) => tx(v, locale, fallback);
  const ld = [
    ...props.ld,
    ...page.sections.flatMap((s): object[] => {
      if (s.kind === "faq")
        return faqLd(s.items.map((i) => ({ question: tt(i.question), answer: tt(i.answer) })));
      if (s.kind === "programmes")
        return coursesLd(
          (liveItems(props.live, s.id) ?? []).map((i) => ({
            name: tt(i.label),
            description: tt(i.description),
          })),
          { name: org.name, id: org.id, url: org.url },
        );
      if (s.kind === "branches")
        return placesLd(
          (liveItems(props.live, s.id) ?? []).map((i) => ({
            name: tt(i.label),
            address: tt(i.address),
            location: i.location ?? null,
          })),
          org,
        );
      return [];
    }),
  ];
  // The page's first section names it (h1) when it has a title; otherwise a hidden h1 does.
  const lead = page.sections[0];
  const firstHasHeading =
    !!lead && lead.kind !== "numbers" && "title" in lead && !!tt(lead.title as never);
  return (
    <AcademyShell ctx={ctx} ld={ld}>
      {firstHasHeading ? null : <h1 className="sr">{tt(page.title)}</h1>}
      {page.sections.map((s, i) => (
        <SiteSection ctx={ctx} first={i === 0 && firstHasHeading} key={s.id} s={s} />
      ))}
    </AcademyShell>
  );
}

/**
 * The frame every revamped page shares (skip link, announcement, header, JSON-LD, <main>, footer):
 * the academy's pages and the generated ones (components/site/generated) alike.
 */
export function AcademyShell({
  ctx,
  ld,
  children,
}: {
  ctx: SiteCtx;
  ld: object[];
  children: ReactNode;
}) {
  return (
    <>
      <SkipLink ctx={ctx} />
      <Announcement ctx={ctx} />
      <SiteHeader ctx={ctx} />
      {/* A string child: React writes it verbatim (only `</script` is neutralised), no HTML. */}
      {ld.length ? <script type="application/ld+json">{ldJson(ld)}</script> : null}
      <main className="st-main" id="content" tabIndex={-1}>
        {children}
      </main>
      <SiteFooter ctx={ctx} />
    </>
  );
}

/** The context of a page that is not one of the document's (a generated page). */
export function generatedCtx(o: {
  found: PublicSite & { v2: PublicSiteDocument };
  path: string;
  title: SiteText;
  locale: SiteLocale;
  fallback: SiteLocale;
  languages: SiteLocale[];
  live: SiteLiveData | null;
  now: Date;
}): SiteCtx {
  return {
    doc: o.found.v2,
    page: { id: "generated", path: o.path, title: o.title, sections: [] },
    locale: o.locale,
    fallback: o.fallback,
    languages: o.languages,
    labels: LABELS[o.locale],
    v2: V2_LABELS[o.locale],
    frame: FRAME[o.locale],
    live: o.live,
    now: o.now,
    academy: { name: o.found.academy.name, logo: httpsUrl(o.found.academy.logoUrl) },
    path: o.path,
  };
}
