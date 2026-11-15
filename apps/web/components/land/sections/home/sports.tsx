import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { HomeSportsSection } from "@/lib/marketing/content";

import { Eyebrow, More, Title } from "../../kit/base";
import { Fan, MotionRuntime } from "../../kit/motion";
import { PlayerCard, playerCardView } from "../../kit/player-card";
import type { SectionProps } from "../types";

/**
 * `homeSports` — every sport (direction B of the home hero, LandHomeHeroB, made a section): the
 * headline and the sentence centred, then five player cards from five sports fanned across the
 * page over their training surfaces, each with where it trains today. The cards are the one player
 * card (PAGE-TYPES 15): each tilts and its foil catches the light on hover and on a touch drag, and
 * turns over on a press. On arrival the cards fan out from a stack, 60 ms apart (the kit's `Fan`),
 * and the court lines draw under them (once, styles/land/home.css). The fan is wider than the
 * column: on a phone the middle cards show and the outer ones are cut by the page's edges.
 */
export function HomeSports({ section }: SectionProps<HomeSportsSection>) {
  const id = section.anchor ?? section._key;
  const mid = (section.cards.length - 1) / 2;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight hsp-sec", section.tone === "muted" && "alt")}
      id={id}
    >
      <MotionRuntime />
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
        <span aria-hidden="true" className="hsp-band">
          <span className="hsp-lines" />
        </span>
        <Fan as="ul" className="hsp-fan" gap={-12}>
          {section.cards.map(({ card, venue }, i) => {
            const view = playerCardView(card, section.cardLabels);
            const off = i - mid;
            return (
              <li
                key={card.key}
                className="hsp-slot"
                data-mid={off === 0 ? "" : undefined}
                style={{ "--i": i, "--off": off } as CSSProperties}
              >
                <PlayerCard labels={section.cardLabels} view={view} />
                <span className="hsp-venue pc-tone" data-sport={view.sport}>
                  <i aria-hidden="true" />
                  {venue}
                </span>
              </li>
            );
          })}
        </Fan>
      </div>
    </section>
  );
}
