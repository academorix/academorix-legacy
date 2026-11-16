import { Check } from "@gravity-ui/icons";
import { CARD_TIER_THRESHOLDS } from "@academorix/domain";

import type { PlayerCardHoloSection } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Checks, Eyebrow, More, Section, Title } from "../../kit/base";
import { MotionRuntime } from "../../kit/motion";
import { Rail } from "../../kit/rail";
import { CARD_TIERS, PlayerCard, TierMetal, playerCardView } from "../../kit/player-card";
import type { SectionProps } from "../types";
import { HoloCardStage } from "./holo/card-stage";

/**
 * `playerCardHolo` — "A card worth earning" (board LandPlayerCardHolo, drawn with the one player
 * card, PAGE-TYPES 15): the words beside the showcase stage, which plays through the ten sports
 * until the visitor picks a card; under it the shelf of ten cards to pick from and the tier ladder
 * from the registry's thresholds. Every figure on a card comes from the sport registry.
 */
export function PlayerCardHolo({ section }: SectionProps<PlayerCardHoloSection>) {
  const id = section.anchor ?? section._key;
  const labels = section.labels;
  const views = section.cards.map((c) => playerCardView(c, section.cardLabels));
  const t = CARD_TIER_THRESHOLDS;
  const thresholds = {
    silver: t.silver,
    gold: t.gold,
    elite: t.elite,
    silverTop: t.gold - 1,
    goldTop: t.elite - 1,
  };
  const rules = {
    bronze: labels.tierRules.bronze,
    silver: labels.tierRules.silver,
    gold: labels.tierRules.gold,
    elite: labels.tierRules.elite,
  };

  return (
    <Section head={false} id={id} stage="picture" tone={section.tone ?? "night"}>
      <MotionRuntime />
      <div className="pch-sec">
        <div className="pch-text flex min-w-0 flex-col items-start gap-6">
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
        <HoloCardStage
          keys={views.map((v) => v.key)}
          labels={labels}
          ladder={
            <div className="flex min-w-0 flex-col gap-1.5">
              <h3 className="ld-h4">{labels.ladderTitle}</h3>
              {labels.ladderBody ? (
                <p className="ld-small text-muted">{labels.ladderBody}</p>
              ) : null}
              <ul className="pch-ladder">
                {CARD_TIERS.map((tier) => (
                  <li key={tier.tier}>
                    <TierMetal name={tier.name} tier={tier.tier} />
                    <span>{tier.name}</span>
                    <small>{fill(rules[tier.tier as keyof typeof rules], thresholds)}</small>
                  </li>
                ))}
              </ul>
            </div>
          }
          shelf={
            <div className="flex min-w-0 flex-col gap-1.5">
              <Rail
                gap={16}
                head={
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <h3 className="ld-h4" id={`${id}-pick`}>
                      {labels.pickTitle}
                    </h3>
                    {labels.pickBody ? (
                      <p className="ld-small text-muted">{labels.pickBody}</p>
                    ) : null}
                  </span>
                }
                kind="picture"
                labels={{
                  region: labels.pickTitle,
                  previous: labels.shelfPrevious,
                  next: labels.shelfNext,
                }}
              >
                {views.map((v) => (
                  <figure key={v.key} className="pch-item">
                    <span aria-hidden="true" className="pch-ck">
                      <Check />
                    </span>
                    <PlayerCard
                      labels={section.cardLabels}
                      mode="pick"
                      pickLabel={fill(labels.pickCard, {
                        name: v.name,
                        sport: v.sportName.toLocaleLowerCase("en"),
                      })}
                      view={v}
                    />
                    <figcaption>
                      <b>{v.name}</b>
                      <small>{v.pickLine}</small>
                    </figcaption>
                  </figure>
                ))}
              </Rail>
            </div>
          }
          stage={views.map((v, i) => (
            <PlayerCard key={v.key} stage eager={i === 0} labels={section.cardLabels} view={v} />
          ))}
        />
      </div>
    </Section>
  );
}
