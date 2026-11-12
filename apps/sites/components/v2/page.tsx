import type { PublicSiteDocument, SiteLiveData, SiteLocale } from "@academorix/domain";

import { LABELS } from "@/lib/labels";
import { ldJson, organizationId } from "@/lib/ld";
import { siteOrigin } from "@/lib/seo";
import type { PublicSite } from "@/lib/site";
import { V2_LABELS } from "@/lib/v2-labels";
import { coursesLd, faqLd, liveItems, pageAt, placesLd, tx } from "@/lib/v2-view";

import { V2Footer, V2Header, V2Main, type V2Ctx } from "./site";

/*
 * One page of a redesigned academy site (plan sites-builder-2026-11-12, Stage 1). The route
 * (`app/[locale]/[[...path]]/page.tsx`) resolves the host, the language and the page exactly as
 * for the classic site and hands over here when the API answered `renderer: "v2"`. `ld` is the
 * route's own JSON-LD (organization, breadcrumb, typed events); this adds the nodes of the new
 * sections, built from real published data only.
 */
export function V2Page(props: {
  found: PublicSite & { v2: PublicSiteDocument };
  path: string;
  locale: SiteLocale;
  fallback: SiteLocale;
  languages: SiteLocale[];
  live: SiteLiveData | null;
  logo: string | null;
  /** The time of this request (typed events list only what is still to come). */
  now: Date;
  ld: object[];
}) {
  const { found, locale, fallback } = props;
  const doc = found.v2;
  const page = pageAt(doc, props.path);
  if (!page) return null;
  const ctx: V2Ctx = {
    doc,
    page,
    locale,
    fallback,
    labels: LABELS[locale],
    v2: V2_LABELS[locale],
    live: props.live,
    now: props.now,
    academy: { name: found.academy.name, logo: props.logo },
  };
  const origin = siteOrigin(found.primaryHost);
  const org = { id: organizationId(origin), name: found.academy.name, url: `${origin}/` };
  const t = (v: Parameters<typeof tx>[0]) => tx(v, locale, fallback);
  const ld = [
    ...props.ld,
    ...page.sections.flatMap((s): object[] => {
      if (s.kind === "faq")
        return faqLd(s.items.map((i) => ({ question: t(i.question), answer: t(i.answer) })));
      if (s.kind === "programmes")
        return coursesLd(
          (liveItems(props.live, s.id) ?? []).map((i) => ({
            name: t(i.label),
            description: t(i.description),
          })),
          { name: org.name, id: org.id, url: org.url },
        );
      if (s.kind === "branches")
        return placesLd(
          (liveItems(props.live, s.id) ?? []).map((i) => ({
            name: t(i.label),
            address: t(i.address),
            location: i.location ?? null,
          })),
          org,
        );
      return [];
    }),
  ];
  // The other language for the header link (the canvas shows one, the footer lists them all).
  const other = props.languages.find((l) => l !== locale) ?? null;
  return (
    <>
      <a className="v2-skip" href="#content">
        {ctx.labels.skip}
      </a>
      <V2Header ctx={ctx} otherLocale={other} />
      {/* A string child: React writes it verbatim (only `</script` is neutralised), no HTML. */}
      {ld.length ? <script type="application/ld+json">{ldJson(ld)}</script> : null}
      <V2Main ctx={ctx} />
      <V2Footer ctx={ctx} languages={props.languages} />
    </>
  );
}
