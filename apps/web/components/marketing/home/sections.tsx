/** `_type → component` map for home-page and product-visualisation sections. */
import { sport } from "@academorix/domain";
import { ArrowRight } from "@gravity-ui/icons";
import Image from "next/image";
import Link from "next/link";

import type {
  AcademyChartsSection,
  DayTimelineSection,
  HomeSection,
  PersonaHeroSection,
  RtlDemoSection,
  SportGridSection,
  SportSwitcherSection,
  TrustLogosSection,
} from "@/lib/marketing/content";
import { localePath } from "@/lib/i18n/locale";
import { fill } from "@/lib/marketing/copy";
import { sportCard } from "@/lib/marketing/sport-cards";
import { sportTerms } from "@/lib/marketing/sport-terms";
import { sanityLoader, urlFor } from "@/lib/sanity/image";

import { programmeOf } from "../programmes";
import { SectionShell, textLinkCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { SportGrid } from "../sport-grid";
import { AcademyCharts } from "./academy-charts";
import { DayTimeline } from "./day-timeline";
import { PersonaHero } from "./persona-hero";
import { RtlDemo } from "./rtl-demo";
import { SportSwitcher, type SwitcherItem } from "./sport-switcher";

function PersonaHeroBlock({ section }: SectionProps<PersonaHeroSection>) {
  return <PersonaHero section={section} />;
}

function DayTimelineBlock({ section }: SectionProps<DayTimelineSection>) {
  return (
    <SectionShell section={section}>
      <DayTimeline section={section} />
    </SectionShell>
  );
}

/** Resolves each slug to plain switcher data on the server (registry words, card config, tint). */
function SportSwitcherBlock({ section, site }: SectionProps<SportSwitcherSection>) {
  const labels = site.settings.labels;
  const items: SwitcherItem[] = section.sports
    // Only sports with a page (a `sport` document) and the universal profile: a registry key
    // without a page would show as "Your sport" and link to a 404.
    .filter((slug) => slug === "generic" || slug in site.sportNames)
    .map((slug) => {
      const card = sportCard(slug);
      const s = sport(card.inRegistry ? slug : null);
      const t = sportTerms(card.inRegistry ? slug : null, site.locale);
      const name =
        slug === "generic" ? labels.sportsGrid.yourSport : (site.sportNames[slug] ?? card.name);
      const terms = {
        event: t.event.toLocaleLowerCase(site.locale),
        venue: t.venue.toLocaleLowerCase(site.locale),
        squad: t.squad.toLocaleLowerCase(site.locale),
        score: t.score.toLocaleLowerCase(site.locale),
      };
      return {
        slug,
        name,
        pictogram: card.pictogram,
        pattern: card.pattern,
        tint: `var(--programme-${programmeOf(s)})`,
        card,
        words:
          slug === "generic"
            ? fill(labels.switcher.genericSentence, terms)
            : fill(labels.switcher.sentence, {
                ...terms,
                sport: name.toLocaleLowerCase(site.locale),
              }),
        href: localePath(slug === "generic" ? "/sports" : `/sports/${slug}`, site.locale),
        roadmap: !card.inRegistry,
      };
    });
  return (
    <SectionShell section={section}>
      <SportSwitcher items={items} labels={labels.switcher} />
      {section.link ? (
        <p className="mt-8">
          <Link className={textLinkCls} href={section.link.href}>
            {section.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Link>
        </p>
      ) : null}
    </SectionShell>
  );
}

function SportGridBlock({ section, site }: SectionProps<SportGridSection>) {
  return (
    <SectionShell section={section}>
      <SportGrid
        cardKinds={site.settings.labels.switcher.cardKinds}
        labels={site.settings.labels.sportsGrid}
        locale={site.locale}
        sportNames={site.sportNames}
      />
    </SectionShell>
  );
}

function AcademyChartsBlock({ section }: SectionProps<AcademyChartsSection>) {
  return (
    <SectionShell section={section}>
      <AcademyCharts />
      <p className="type-caption mt-3 text-muted">{section.note}</p>
    </SectionShell>
  );
}

function RtlBlock({ section }: SectionProps<RtlDemoSection>) {
  return (
    <SectionShell section={section}>
      <RtlDemo section={section} />
    </SectionShell>
  );
}

/**
 * Club and academy logos. Only logos with an image and `permissionConfirmed` render; with none,
 * the section renders nothing at all (no heading, no empty strip).
 */
function TrustLogosBlock({ section }: SectionProps<TrustLogosSection>) {
  const logos = (section.logos ?? []).filter((l) => l.permissionConfirmed && l.logo?.asset);
  if (!logos.length) return null;
  return (
    <section
      aria-label={section.eyebrow ?? section.title}
      className="px-4 py-10 sm:px-6 lg:px-10"
      data-trust-logos=""
    >
      <div className="mx-auto flex max-w-7xl flex-col items-center gap-6">
        {section.eyebrow ? <p className="type-label text-muted">{section.eyebrow}</p> : null}
        <ul className="flex flex-wrap items-center justify-center gap-x-10 gap-y-6">
          {logos.map((l) => {
            const img = (
              <Image
                alt={l.logo?.alt || l.name}
                className="h-10 w-auto opacity-80 grayscale transition hover:opacity-100 hover:grayscale-0 motion-reduce:transition-none"
                height={80}
                loader={sanityLoader}
                src={urlFor(l.logo!).url()}
                sizes="200px"
                width={200}
              />
            );
            return (
              <li key={l.name}>
                {l.href ? (
                  <a href={l.href} rel="noopener noreferrer" target="_blank">
                    {img}
                  </a>
                ) : (
                  img
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export const HOME_SECTIONS: SectionRenderers<HomeSection> = {
  trustLogos: TrustLogosBlock,
  personaHero: PersonaHeroBlock,
  dayTimeline: DayTimelineBlock,
  sportSwitcher: SportSwitcherBlock,
  sportGrid: SportGridBlock,
  academyCharts: AcademyChartsBlock,
  rtlDemo: RtlBlock,
};
