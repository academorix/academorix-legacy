import { TERMINOLOGY_KEYS, sport, type AttributeDef, type Terminology } from "@academorix/domain";
import type { PictogramName } from "@academorix/brand/pictograms";
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import type {
  CardGallerySection,
  PersonaKey,
  PlayerCardSection,
  SportAttributesSection,
  SportHeroSection,
  SportRolesSection,
  SportSection,
  SportTerminologySection,
} from "@/lib/marketing/content";
import { sportCard } from "@/lib/marketing/sport-cards";

import { Pictogram } from "../pictogram";
import { PlayerCard } from "../player-card";
import { SectionShell, cardCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";
import { SportHeroView } from "./heroes";

const ROLE: Record<
  PersonaKey,
  { label: string; plural: string; pictogram: PictogramName; href: string; where: string }
> = {
  owner: {
    label: "Academy owner",
    plural: "academy owners",
    pictogram: "report",
    href: "/solutions/academy-owners",
    where: "Web console",
  },
  coach: {
    label: "Coach",
    plural: "coaches",
    pictogram: "coach",
    href: "/solutions/coaches",
    where: "Mobile app",
  },
  parent: {
    label: "Parent",
    plural: "parents",
    pictogram: "guardian",
    href: "/solutions/parents",
    where: "Mobile app",
  },
  athlete: {
    label: "Athlete",
    plural: "athletes",
    pictogram: "athlete",
    href: "/solutions/athletes",
    where: "Mobile app",
  },
};

/** Generic names for each relabelable term — the "before" column of the terminology table. */
const TERM_LABEL: Record<keyof Terminology, string> = {
  event: "Fixture",
  events: "Fixtures",
  training: "Training session",
  venue: "Venue",
  score: "Score",
  mvp: "Top award",
  squad: "Group",
  position: "Position",
};

function SportHero({ section, doc }: SectionProps<SportHeroSection>) {
  if (doc._type !== "sport") return null;
  return (
    <SportHeroView
      pictogram={doc.pictogram}
      roadmap={doc.status === "roadmap"}
      section={section}
      theme={doc.theme}
    />
  );
}

function SportRoles({ section }: SectionProps<SportRolesSection>) {
  return (
    <SectionShell section={section}>
      <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {section.items.map((item, i) => {
          const r = ROLE[item.role];
          return (
            <li
              key={item.role}
              className={cn(cardCls, "group relative flex flex-col gap-4 overflow-hidden p-6")}
            >
              <span
                aria-hidden
                className="absolute inset-x-0 top-0 h-1 bg-(--sport-tint,var(--mark))"
              />
              <div className="flex items-center justify-between">
                <span className="flex size-10 items-center justify-center rounded-(--radius) bg-accent-soft text-accent-soft-foreground">
                  <Pictogram name={r.pictogram} size={20} />
                </span>
                <span
                  aria-hidden
                  className="font-display text-[32px] leading-none font-black text-foreground/10 italic tabular-nums"
                >
                  0{i + 1}
                </span>
              </div>
              <div>
                <p className="type-label text-mark">
                  {r.label} · <span className="text-muted">{r.where}</span>
                </p>
                <h3 className="type-h2 mt-1">{item.headline}</h3>
              </div>
              <ul className="flex flex-col gap-2 text-sm text-muted">
                {item.points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <span
                      aria-hidden
                      className="mt-2 h-1 w-2.5 shrink-0 bg-mark [transform:skewX(var(--lean))]"
                    />
                    {p}
                  </li>
                ))}
              </ul>
              <Link
                className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-link after:absolute after:inset-0 hover:underline focus-visible:outline-none"
                href={r.href}
              >
                Academorix for {r.plural}
                <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Link>
            </li>
          );
        })}
      </ol>
    </SectionShell>
  );
}

function PlayerCardBlock({ section }: SectionProps<PlayerCardSection>) {
  const card = sportCard(section.sport);
  return (
    <SectionShell section={section}>
      <div className="grid items-center gap-12 lg:grid-cols-[auto_1fr]">
        <div className="flex justify-center">
          <PlayerCard card={card} className="rotate-[-2deg] motion-reduce:rotate-0" />
        </div>
        <ul className="flex flex-col gap-4">
          {section.points.map((p, i) => (
            <li key={p} className="flex gap-4">
              <span className="font-display text-[40px] leading-[0.85] font-black text-mark italic tabular-nums">
                {i + 1}
              </span>
              <p className="type-body-lg pt-1">{p}</p>
            </li>
          ))}
          <li className="type-small text-muted">
            Sharing a card needs guardian consent for under-18s, shows a first name only and never a
            school or location.
          </li>
        </ul>
      </div>
    </SectionShell>
  );
}

function SportTerminologyBlock({ section, doc }: SectionProps<SportTerminologySection>) {
  const roadmap = doc._type === "sport" && doc.status === "roadmap";
  const words = sport(roadmap ? null : section.sport).terminology;
  return (
    <SectionShell section={section}>
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className={cn(cardCls, "overflow-x-auto")}>
          <table className="w-full text-sm">
            <caption className="sr-only">Generic term and the word {doc.title} uses</caption>
            <thead>
              <tr className="border-b border-separator">
                <th className="type-label px-5 py-3 text-start text-muted" scope="col">
                  Generic term
                </th>
                <th className="type-label px-5 py-3 text-start text-muted" scope="col">
                  {roadmap ? "Universal profile" : doc.title}
                </th>
              </tr>
            </thead>
            <tbody>
              {TERMINOLOGY_KEYS.map((k) => (
                <tr key={k} className="border-b border-separator last:border-0">
                  <th className="px-5 py-3 text-start font-normal text-muted" scope="row">
                    {TERM_LABEL[k]}
                  </th>
                  <td className="px-5 py-3 text-lg font-semibold">{words[k]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <figure className="dark flex flex-col justify-between gap-6 rounded-[6px] bg-background p-6 text-foreground">
          <span
            aria-hidden
            className="h-1 w-10 bg-(--sport-tint,var(--mark)) [transform:skewX(var(--lean))]"
          />
          <blockquote className="type-h2">“{section.example}”</blockquote>
          <figcaption className="text-sm text-muted">
            How a reminder reads in the app — every word from the registry, relabelable per academy.
          </figcaption>
        </figure>
      </div>
    </SectionShell>
  );
}

function describe(a: AttributeDef): string {
  switch (a.type) {
    case "rating":
      return `Rated ${a.min ?? 1}–${a.max ?? 99}`;
    case "duration":
      return `Time in ${a.unit === "s" ? "seconds" : (a.unit ?? "units")}${a.lowerIsBetter ? ", lower is better" : ""}`;
    case "select":
      return `One of ${a.options?.join(", ") ?? "a list"}`;
    case "number":
      return a.unit ? `Number, ${a.unit}` : "Number";
    case "boolean":
      return "Yes or no";
  }
}

function SportAttributesBlock({ section, doc }: SectionProps<SportAttributesSection>) {
  const roadmap = doc._type === "sport" && doc.status === "roadmap";
  const set = sport(roadmap ? null : section.sport).attributeSet;
  const groups = Array.from(new Set(set.attributes.map((a) => a.group)));
  return (
    <SectionShell section={section}>
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g} className={cn(cardCls, "flex flex-col gap-3 p-5")}>
              <p className="type-label text-muted">{g}</p>
              <ul className="flex flex-col gap-3">
                {set.attributes
                  .filter((a) => a.group === g)
                  .map((a) => (
                    <li key={a.key} className="flex flex-col">
                      <span className="font-semibold">{a.label}</span>
                      <span className="text-sm text-muted">{describe(a)}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
        <div className={cn(cardCls, "flex flex-col gap-4 p-6")}>
          <p className="type-label text-mark">How it&apos;s assessed</p>
          <ol className="flex flex-col gap-3">
            {section.howAssessed.map((h, i) => (
              <li key={h} className="flex gap-3">
                <span className="type-data flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent-soft-foreground">
                  {i + 1}
                </span>
                <span className="text-sm">{h}</span>
              </li>
            ))}
          </ol>
          <p className="type-caption mt-auto text-muted">
            Attribute set version {set.version}. A new version never rewrites past assessments.
          </p>
        </div>
      </div>
    </SectionShell>
  );
}

function CardGallery({ section }: SectionProps<CardGallerySection>) {
  return (
    <SectionShell section={section}>
      <ul className="-mx-4 flex snap-x snap-mandatory gap-8 overflow-x-auto px-4 pt-2 pb-8 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">
        {section.sports.map((slug) => {
          const card = sportCard(slug);
          return (
            <li key={slug} className="flex shrink-0 snap-center flex-col items-center gap-3">
              <PlayerCard card={card} />
              <Link
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-link hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={slug === "generic" ? "/demo" : `/sports/${slug}`}
              >
                {slug === "generic" ? "Your sport, on the universal card" : `${card.name}${card.inRegistry ? "" : " · planned"}`}
                <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Link>
            </li>
          );
        })}
      </ul>
    </SectionShell>
  );
}

export const SPORT_SECTIONS: SectionRenderers<SportSection> = {
  cardGallery: CardGallery,
  sportHero: SportHero,
  sportRoles: SportRoles,
  sportTerminology: SportTerminologyBlock,
  sportAttributes: SportAttributesBlock,
  playerCard: PlayerCardBlock,
};
