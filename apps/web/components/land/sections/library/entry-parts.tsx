/**
 * Parts shared by the article, playbook and template pages: the breadcrumb, "Keep going" (the
 * related cards), the academy letter and the closing band (the hub's actions under the page's own
 * words), all read from `/resources`.
 */
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type {
  CtaSection,
  LibraryBand,
  LibraryDoc,
  LibraryKitSection,
  LibraryNewsletterSection,
  LibraryRelated,
  PageDoc,
  SiteSettingsDoc,
} from "@/lib/marketing/content";

import { More, Title } from "../../kit/base";
import { CtaBand } from "../core";
import type { SiteContext } from "../types";
import { DocCard } from "./cards";
import { LibraryNewsletter } from "./newsletter";

type Labels = SiteSettingsDoc["labels"]["library"];

export function Crumb({
  kit,
  locale,
  kind,
  current,
}: {
  kit: LibraryKitSection;
  locale: Locale;
  /** The hub's filter of this kind (`/resources?type=…`). */
  kind: { label: string; type: "articles" | "playbooks" | "templates" };
  current: string;
}) {
  return (
    <nav aria-label={kit.words.breadcrumb} className="rs-crumb">
      {/* states: .rs-crumb a, library.css */}
      <a href={localePath("/resources", locale)}>{kit.words.resources}</a>
      {/* rtl-mirrored: .rs-crumb svg in library.css */}
      <ArrowRight aria-hidden="true" />
      {/* states: .rs-crumb a, library.css */}
      <a href={`${localePath("/resources", locale)}?type=${kind.type}`}>{kind.label}</a>
      {/* rtl-mirrored: .rs-crumb svg in library.css */}
      <ArrowRight aria-hidden="true" />
      <span aria-current="page">{current}</span>
    </nav>
  );
}

/** "Keep going": the related documents as cards with their covers. */
export function Related({
  related,
  index,
  kit,
  labels,
  locale,
  columns = 3,
}: {
  related: LibraryRelated;
  index: Map<string, LibraryDoc>;
  kit: LibraryKitSection;
  labels: Labels;
  locale: Locale;
  columns?: 3 | 4;
}) {
  const docs = related.items.map((s) => index.get(s)).filter((d): d is LibraryDoc => Boolean(d));
  if (!docs.length) return null;
  return (
    <section aria-labelledby="rs-rl" className="ld-sec tight" id="related">
      <div className="ld-wrap">
        <div className="rs-sh">
          <div>
            {related.eyebrow ? <p className="ld-eyebrow">{related.eyebrow}</p> : null}
            <Title id="rs-rl" mark={related.titleMark}>
              {related.title}
            </Title>
          </div>
          <More className="flex-none" href={localePath(kit.words.allResources.href, locale)}>
            {kit.words.allResources.label}
          </More>
        </div>
        <div className={cn("rs-trio", columns === 4 && "c4")}>
          {docs.map((d) => (
            <DocCard
              key={d._id}
              doc={d}
              height={220}
              kit={kit}
              labels={labels}
              locale={locale}
              style="kind"
              summary={false}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

/** The site context the hub's sections need when drawn on another page. */
export function siteOf(locale: Locale, settings: SiteSettingsDoc): SiteContext {
  return { locale, settings, plans: [], trialBand: null, priceNote: null, sportNames: {} };
}

/** The academy letter of `/resources`, under an article or a playbook. */
export function Letter({ hub, site }: { hub: PageDoc | null; site: SiteContext }) {
  const letter = hub?.sections.find(
    (s): s is LibraryNewsletterSection => s._type === "libraryNewsletter",
  );
  if (!hub || !letter) return null;
  return <LibraryNewsletter doc={hub} section={letter} site={site} />;
}

/**
 * The closing band: the page's own words (`band`) over the actions of `fallback` (the hub's band,
 * or the type's); without words of its own, `fallback` as it is.
 */
export function Band({
  band,
  fallback,
  doc,
  site,
}: {
  band?: LibraryBand;
  fallback: CtaSection | undefined;
  doc: PageDoc | null;
  site: SiteContext;
}) {
  if (!fallback || !doc) return null;
  const section: CtaSection = band
    ? {
        ...fallback,
        eyebrow: band.eyebrow,
        title: band.title,
        titleMark: band.titleMark,
        body: band.body,
      }
    : fallback;
  return <CtaBand doc={doc} section={section} site={site} />;
}
