/**
 * `platformCoaching` — "04 · Coaching" (ACA-2306): the band's head, a sport picker, then a sample card
 * that turns over (no name, no photo) beside a Coach Studio board, and a row of the area's other
 * capabilities. Everything a sport changes comes from the sport registry in `@academorix/domain`:
 * the card's stat abbreviations and how a value is written (`CARD_CONFIGS`, the attribute's type),
 * the board's surface (`CARD_CONFIGS[key].pattern`, drawn by the brand's sport patterns) and the
 * sport's words (`siteTerminology`, the registry's terms in the page's language). The content holds
 * only the sample values and the labels. No sport is ever tested by name. Server component; the
 * picker and the turn are the island (`./coaching-client`).
 */
import { CARD_CONFIGS, formatSwimTime, sport, type SportKey } from "@academorix/domain";

import type { PlatformCoachingSection } from "@/src/constants/marketing/content";
import { siteTerminology } from "@/src/functions/marketing/sport-terms.function";

import { More, Section } from "#components/land/kit/base";
import { SportPattern } from "#components/land/brand/sport-pattern";
import type { SectionProps } from "../types";
import { CoachingStage, type CoachingView } from "./coaching-client";
import { SplitHead } from "./overview";
import { CardRow } from "./parts";

/** A sample value as the card writes it: a time for a duration attribute, else the number. */
function statValue(key: SportKey, statKey: string, value: number | undefined): string {
  if (value === undefined) return "—";
  const attr = sport(key).attributeSet.attributes.find((a) => a.key === statKey);
  return attr?.type === "duration" ? formatSwimTime(value) : String(value);
}

export function PlatformCoaching({ section, site }: SectionProps<PlatformCoachingSection>) {
  const id = section.anchor ?? section._key;
  const views: CoachingView[] = section.sports
    .filter((s) => s.sport in CARD_CONFIGS)
    .map((s) => {
      const key = s.sport as SportKey;
      const config = CARD_CONFIGS[key];
      const words = siteTerminology(key, site.locale);
      return {
        key,
        label: s.label,
        meta: `${s.label} · ${words.position}: ${s.position}`,
        stats: config.stats
          .slice(0, 6)
          .map((st, i) => ({ abbr: st.abbr, value: statValue(key, st.key, s.values[i]) })),
        terms: section.terms.map((t) => ({ label: t.label, value: words[t.key] })),
        surface: <SportPattern className="pf-co-surface" kind={config.pattern} />,
      };
    });
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <CoachingStage
        boardLabel={section.boardLabel}
        boardLink={
          <More className="pf-co-link" href={section.boardLink.href}>
            {section.boardLink.label}
          </More>
        }
        card={section.card}
        sportsLabel={section.sportsLabel}
        turnLabel={section.turnLabel}
        views={views}
      />
      <CardRow cards={section.cards} />
    </Section>
  );
}
