import type { PlayerCardHoloSection } from "@/lib/marketing/content";

import { Checks, Eyebrow, More, Section, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { holoCardView, tierLadder } from "./holo/card-model";
import { HoloStage } from "./holo/holo-stage";

/**
 * `playerCardHolo` — the player card section (board LandPlayerCardHolo, replacing the sport
 * switcher): the words beside one large card that tilts toward the pointer and turns over, the
 * radio cards that choose one of four children in four sports, and the tier ladder. Every figure
 * on a card (overall, tier, stat names, times) comes from the sport registry.
 */
export function PlayerCardHolo({ section }: SectionProps<PlayerCardHoloSection>) {
  const id = section.anchor ?? section._key;
  const views = section.cards.map((c) => holoCardView(c, section.labels));
  return (
    <Section head={false} id={id} tone={section.tone ?? "night"}>
      <div className="hc-sec">
        <div className="hc-text flex min-w-0 flex-col items-start gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-lead">{section.lede}</p> : null}
          {section.points?.length ? <Checks items={section.points} /> : null}
          {section.links?.length ? (
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {section.links.map((l) => (
                <More key={l.href} href={l.href}>
                  {l.label}
                </More>
              ))}
            </div>
          ) : null}
        </div>
        <HoloStage labels={section.labels} ladder={tierLadder(section.labels)} views={views} />
      </div>
    </Section>
  );
}
