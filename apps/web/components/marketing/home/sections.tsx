/** `_type → component` map for home-page and product-visualisation sections. */
import { sport } from "@academorix/domain";
import { ArrowRight } from "@gravity-ui/icons";
import Link from "next/link";

import type {
  AcademyChartsSection,
  DayTimelineSection,
  HomeSection,
  PersonaHeroSection,
  RoiCalculatorSection,
  RtlDemoSection,
  SportGridSection,
  SportSwitcherSection,
} from "@/lib/marketing/content";
import { sportCard } from "@/lib/marketing/sport-cards";

import { programmeOf } from "../programmes";
import { SectionShell, textLinkCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { SportGrid } from "../sport-grid";
import { AcademyCharts } from "./academy-charts";
import { DayTimeline } from "./day-timeline";
import { PersonaHero } from "./persona-hero";
import { RoiCalculator } from "./roi-calculator";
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
function SportSwitcherBlock({ section }: SectionProps<SportSwitcherSection>) {
  const items: SwitcherItem[] = section.sports.map((slug) => {
    const card = sportCard(slug);
    const s = sport(card.inRegistry ? slug : null);
    const t = s.terminology;
    return {
      slug,
      name: card.name,
      pictogram: card.pictogram,
      pattern: card.pattern,
      tint: `var(--programme-${programmeOf(s)})`,
      card,
      words: `A ${t.event.toLowerCase()} on the ${t.venue.toLowerCase()}, a ${t.squad.toLowerCase()} to pick, progress scored in ${t.score.toLowerCase()} — ${card.name === "Your sport" ? "the universal profile, for any sport not coded yet" : `in ${card.name.toLowerCase()}'s own words`}.`,
      href: slug === "generic" ? "/sports" : `/sports/${slug}`,
      roadmap: !card.inRegistry,
    };
  });
  return (
    <SectionShell section={section}>
      <SportSwitcher items={items} />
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

function SportGridBlock({ section }: SectionProps<SportGridSection>) {
  return (
    <SectionShell section={section}>
      <SportGrid />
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

function RoiBlock({ section }: SectionProps<RoiCalculatorSection>) {
  return (
    <SectionShell section={section}>
      <RoiCalculator section={section} />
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

export const HOME_SECTIONS: SectionRenderers<HomeSection> = {
  personaHero: PersonaHeroBlock,
  dayTimeline: DayTimelineBlock,
  sportSwitcher: SportSwitcherBlock,
  sportGrid: SportGridBlock,
  academyCharts: AcademyChartsBlock,
  roiCalculator: RoiBlock,
  rtlDemo: RtlBlock,
};
