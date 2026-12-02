import type { HomeSportCardsSection } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { Eyebrow, More, Section, Title } from "../../kit/base";
import { MotionRuntime } from "../../kit/motion";
import { PlayerCard, playerCardView } from "../../kit/player-card";
import { Rail } from "../../kit/rail";
import type { SectionProps } from "../types";
import { foldWords } from "./fold-words";
import { PhoneFold } from "./phone-fold";
import { PauseControl, ShelfProgress, SportStage } from "./sport-cards-client";

/**
 * `homeSportCards` — "Every sport, one card" (board LandHomeV3P2; PAGE-TYPES 13, 14, 18): the ONLY
 * card section of the home. A shelf of ten sport cards that scrolls sideways (the kit's Rail, with its
 * fade mask and its one nudge) and one large interactive card beside it. The cards are the one player
 * card; the client stage moves the shelf on one card every 5.5 s (a progress line under the shelf card
 * fills over the hold, WEB-T29) while the large card changes to that
 * sport with the tier-up wipe, looping while it is on screen (ACA-2384). In light the section sits on the page's ground
 * without a panel (the cards carry their own colour); in dark it is the lifted surface panel
 * (`data-ld-stage="picture"`, src/styles/land/home.css).
 *
 * On a phone (ACA-2364, CTO 26 Nov) the head is the title and the lede's first two lines, the rest
 * of the lede and the link behind a "More" tap (`PhoneFold`), so the cards come into view at once.
 * The title stays above the cards: here the picture is the interactive card stage right under the
 * head, and ten cards above an unnamed band would say nothing. Desktop, print and no script keep
 * every word open.
 */
export function HomeSportCards({ section, site }: SectionProps<HomeSportCardsSection>) {
  const id = section.anchor ?? section._key;
  const labels = section.labels;
  // The sport's name in the page's language (its page title), not the registry's English one:
  // the caption under the stage and the card's sport line read it (ACA-2822).
  const views = section.cards.map((c) => {
    const v = playerCardView(c.card, section.cardLabels);
    return { ...v, sportName: site.sportNames[v.sport] ?? v.sportName };
  });
  return (
    <Section head={false} id={id} stage="picture" tone={section.tone} className="hsc-sec">
      <MotionRuntime />
      <div className="hsc-head">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title ?? ""}
          </Title>
        </div>
        <div className="flex min-w-0 flex-col items-start gap-4">
          <PhoneFold
            describedBy={`${id}-heading`}
            lead={section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
            {...foldWords(site)}
          >
            {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          </PhoneFold>
        </div>
      </div>
      <SportStage
        captions={views.map((v, i) => ({ name: v.sportName, what: section.cards[i]?.what ?? "" }))}
        keys={views.map((v) => v.key)}
        labels={labels}
        photos={views.flatMap((v) => (v.portrait ? [v.portrait] : []))}
        shelf={
          <Rail
            className="hsc-rail"
            gap={24}
            head={<PauseControl labels={labels} />}
            kind="picture"
            autoplay={false}
            labels={{ region: labels.shelf, previous: labels.previous, next: labels.next }}
          >
            {views.map((v, i) => (
              <figure key={v.key} className="hsc-item">
                <PlayerCard
                  labels={section.cardLabels}
                  mode="pick"
                  pickLabel={fill(labels.pickCard, {
                    name: v.name,
                    sport: v.sportName.toLocaleLowerCase(site.locale),
                  })}
                  view={v}
                />
                <figcaption className="hsc-where pc-tone" data-sport={v.sport}>
                  <i aria-hidden="true" />
                  <span>{section.cards[i]?.venue}</span>
                  <b dir="ltr">{section.cards[i]?.time}</b>
                </figcaption>
                <ShelfProgress at={i} />
              </figure>
            ))}
          </Rail>
        }
        // eager: a stage card is mounted only when it is shown or next (sport-cards-client.tsx), so
        // its picture loads at once, from the cache the stage warmed while idle (ACA-2382)
        stage={views.map((v) => (
          <PlayerCard key={v.key} stage eager labels={section.cardLabels} view={v} />
        ))}
      />
    </Section>
  );
}
