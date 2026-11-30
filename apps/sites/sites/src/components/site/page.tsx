import type {
  PublicSiteDocument,
  PublicSiteSection,
  SiteLiveData,
  SiteLocale,
  SiteText,
} from "@academorix/domain";
import type { ReactNode } from "react";

import { ldJson, organizationId } from "@/src/functions/ld.function";
import { siteOrigin } from "@/src/functions/seo.function";
import { httpsUrl } from "@/src/functions/site-url.function";
import type { PublicSite } from "@/src/functions/site.function";
import {
  coursesLd,
  faqLd,
  liveItems,
  pageAt,
  placesLd,
  tx,
} from "@/src/functions/v2-view.function";

import { ctxWords, type SiteCtx, type SiteQuery, type Surface } from "./ctx";
import { Announcement, SiteFooter, SiteHeader, SkipLink } from "./frame";
import { SiteSection } from "./sections";
import { offersId, sectionOffers } from "./sections/fees-offers";
import { takedownId } from "./sections/gallery";
import { showsSportTiles, tilesId } from "./sections/programmes";
import { AppBanner } from "./app/banner";

/*
 * One page of a revamped academy site (sites revamp, 14 Nov 2026; replaces the Stage 1 V2Page with
 * the same inputs). The route (`src/app/[locale]/[[...path]]/page.tsx`) resolves the host, the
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
  /** The visited address's query (the live sections' filters, the gallery's page). */
  query?: SiteQuery;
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
    ...ctxWords(found, locale),
    live: props.live,
    now: props.now,
    academy: { name: found.academy.name, logo: props.logo, brand: found.academy.brandColor },
    origin: siteOrigin(found.primaryHost),
    path: page.path,
    preview: props.preview,
    query: props.query,
  };
  ctx.surfaces = planSurfaces(withBands(ctx, page.sections), (s) => leavesPage(ctx, s));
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

/*
 * The surface plan (owner feedback, 14 Nov: "either it's too dark or it's too light"). A page never
 * shows one flat colour: its plain sections alternate the base ground and the raised band, and
 * the bands the academy chose (a brand or pattern hero, a brand or dark features or call to
 * action) keep theirs. A pale hero counts as raised. Between two such bands the plain sections
 * alternate strictly, so two raised (or two base) never touch; the run starts on whichever ground
 * puts more of the sections that read best raised (features, reviews, a plain call to action) on
 * the raised band, raised when it is a tie, base right after a pale hero. A page of text only (a
 * policy) stays on the base ground, read as one document. Sections that draw nothing
 * (`leavesPage`) are skipped, so the rhythm holds on the page as seen.
 */
type Ground = Surface | "band";

const PREFERS_RAISED = new Set<string>(["features", "quotes", "cta"]);

/** The ground a section keeps whatever the plan: a hero or a band in a colour of its own. */
function ownGround(s: PublicSiteSection): Ground | null {
  if (s.kind === "hero") return (s.background ?? "brand") === "plain" ? "raised" : "band";
  if (s.kind === "features") return (s.tone ?? "plain") === "plain" ? null : "band";
  if (s.kind === "cta") return (s.tone ?? "brand") === "plain" ? null : "band";
  return null;
}

/** Sections that render nothing on this page (each section file says when). */
function leavesPage(ctx: SiteCtx, s: PublicSiteSection): boolean {
  const tt = (v: SiteText | null | undefined) => tx(v, ctx.locale, ctx.fallback);
  if (s.kind === "numbers") return !s.items.some((i) => tt(i.value) || tt(i.label));
  if (s.kind === "gallery") return !(s.items ?? []).length;
  if (s.kind === "quotes") return !(s.items ?? []).some((i) => tt(i.quote));
  const items = liveItems(ctx.live, s.id);
  if (s.kind === "branches" || s.kind === "coaches") return items !== null && items.length === 0;
  if (s.kind === "programmes") return items !== null && items.length === 0 && ctx.path === "/";
  return false;
}

/**
 * The page's sections with the bands some of them draw beside themselves, so the surface plan
 * alternates the page as seen: the sport tiles before a multi-sport home preview, the take-down
 * band after a gallery, the offers band after the plans (sections/programmes.tsx,
 * sections/gallery.tsx, sections/fees-offers.tsx read their ground back).
 */
function withBands(ctx: SiteCtx, sections: readonly PublicSiteSection[]): PublicSiteSection[] {
  return sections.flatMap((s): PublicSiteSection[] => {
    if (s.kind === "programmes" && showsSportTiles(ctx, s))
      return [{ ...s, id: tilesId(s.id), kind: "programmes" } as PublicSiteSection, s];
    if (s.kind === "gallery" && (s.items ?? []).length)
      return [s, { id: takedownId(s.id), kind: "text", body: {} } as PublicSiteSection];
    if (s.kind === "fees" && sectionOffers(ctx, s.id))
      return [s, { id: offersId(s.id), kind: "text", body: {} } as PublicSiteSection];
    return [s];
  });
}

export function planSurfaces(
  sections: readonly PublicSiteSection[],
  hidden: (s: PublicSiteSection) => boolean = () => false,
): Map<string, Surface> {
  const plan = new Map<string, Surface>();
  if (sections.every((s) => s.kind === "text")) return plan;
  let before: Ground = "band";
  let run: PublicSiteSection[] = [];
  const close = () => {
    if (run.length) {
      // raised on the even places or on the odd ones: count the preferring sections each way
      const prefer = (start: 0 | 1) =>
        run.filter((s, i) => i % 2 === start && PREFERS_RAISED.has(s.kind)).length;
      const raisedFirst = before !== "raised" && prefer(0) >= prefer(1);
      run.forEach((s, i) => plan.set(s.id, (i % 2 === 0) === raisedFirst ? "raised" : "base"));
    }
    run = [];
  };
  for (const s of sections) {
    if (hidden(s)) continue;
    const own = ownGround(s);
    if (!own) {
      run.push(s);
      continue;
    }
    close();
    before = own;
  }
  close();
  return plan;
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
      <AppBanner ctx={ctx} />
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
  query?: SiteQuery;
}): SiteCtx {
  return {
    doc: o.found.v2,
    page: { id: "generated", path: o.path, title: o.title, sections: [] },
    locale: o.locale,
    fallback: o.fallback,
    languages: o.languages,
    ...ctxWords(o.found, o.locale),
    live: o.live,
    now: o.now,
    academy: {
      name: o.found.academy.name,
      logo: httpsUrl(o.found.academy.logoUrl),
      brand: o.found.academy.brandColor,
    },
    origin: siteOrigin(o.found.primaryHost),
    path: o.path,
    query: o.query,
  };
}
