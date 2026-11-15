import { cn } from "@heroui/styles";

import type { HomeSportsSection } from "@/lib/marketing/content";

import { Eyebrow, More, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { ShotScreen } from "./shot-parts";

/**
 * `homeSports` — every sport (direction B of the home hero, LandHomeHeroB, made a section): the
 * headline and the sentence centred, then five player cards from five sports fanned across the
 * page over their training surfaces (court, mat, pool, floor, pitch), each with where it trains
 * today. The fan is wider than the column: on a phone the middle cards show and the outer ones are
 * cut by the page's edges.
 */
export function HomeSports({ section }: SectionProps<HomeSportsSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight hsp-sec", section.tone === "muted" && "alt")}
      id={id}
    >
      <div className="ld-wrap">
        <header className="ld-head center">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </header>
      </div>
      <div className="hsp-stage">
        <span aria-hidden="true" className="hsp-band" />
        <div className="hsp-fan">
          <ShotScreen shot={section.shot} sizes="(max-width: 767px) 1100px, 1440px" />
        </div>
      </div>
    </section>
  );
}
