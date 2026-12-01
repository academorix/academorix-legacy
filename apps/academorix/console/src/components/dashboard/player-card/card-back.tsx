import { useT } from "@/components/i18n/i18n";
import { tierFrame } from "@academorix/brand/card-frames";
import type { PlayerCardExtras, SpecialCardView } from "@academorix/api";
import {
  cardConfig,
  terminology,
  type CardHistoryEntry,
  type PlayerCardView,
  type SportKey,
} from "@academorix/domain";
import type { ReactNode } from "react";

import { CARD_BLEED, CARD_H, CARD_RADIUS, CARD_W } from "./card-size";
import { specialLine, tierName, tierRanges } from "./card-words";

/*
 * CardFlip: the back of the card, in the same tier frame and the same box as the front. It says
 * what the front cannot: where the tier sits on the scale and what it is rated against, the
 * seasons so far, the special cards, and (Match Day) the season's match totals.
 *
 * Numbers, fail closed: when the card's numbers are hidden (`card.numbersHidden`, from the
 * server's answer) the back shows none either. The scale's range would give the athlete's
 * overall away, and so would the season totals and a count-style milestone.
 */

const HISTORY_ROWS = 3;
const SPECIAL_ROWS = 3;

/** The season totals to list; goals, assists and clean sheets only once there is one. */
const TOTALS = [
  ["appearances", "console.playerCard.back.appearances"],
  ["minutes", "console.playerCard.back.minutes"],
  ["goals", "console.playerCard.back.goals"],
  ["assists", "console.playerCard.back.assists"],
  ["cleanSheets", "console.playerCard.back.cleanSheets"],
] as const;

/** A milestone in the person's language; a kind a newer server adds reads as a translated generic word. */
const milestoneLabel = (t: ReturnType<typeof useT>, kind: string): string =>
  t.dynamic(
    `console.playerCard.back.milestone.${kind}`,
    t("console.playerCard.back.milestone.other"),
  );

/** The sport's scoring word ("Goals", "Points", "Sets") in the person's language; "Score" when the word is not one we know. */
const scoreLabel = (t: ReturnType<typeof useT>, word: string): string =>
  t.dynamic(
    `console.playerCard.back.score.${word.trim().toLowerCase()}`,
    t("console.playerCard.back.score.score"),
  );

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h4 className="type-caption font-bold uppercase tracking-wider opacity-75">{title}</h4>
      {children}
    </section>
  );
}

export function CardBack({
  card,
  history,
  specials,
  season,
  hideNumbersUnderAge,
}: {
  /** The card as dressed for this viewer (`dressCard`). */
  card: PlayerCardView;
  /** Oldest first (`cardHistory`). */
  history: readonly CardHistoryEntry[];
  /** Newest first. */
  specials: readonly SpecialCardView[];
  season: PlayerCardExtras["season"];
  hideNumbersUnderAge: number | null;
}) {
  const t = useT();
  const frame = tierFrame(card.tier);
  const hidden = card.numbersHidden;
  const range =
    card.tier && cardConfig(card.sportKey).tiers.basis === "overall"
      ? tierRanges()[card.tier]
      : null;
  // The scoring word is the sport's own, said in the person's language.
  const scoreWord = scoreLabel(t, terminology(card.sportKey as SportKey).score);
  const recent = [...history].reverse();
  const totals = season
    ? TOTALS.filter(
        ([field]) => field === "appearances" || field === "minutes" || season[field] > 0,
      )
    : [];

  return (
    <section
      aria-label={t("console.playerCard.back.label", { sport: card.sportName })}
      className="relative"
      style={{ width: CARD_W + CARD_BLEED * 2, height: CARD_H + CARD_BLEED * 2 }}
    >
      <div
        className="absolute flex flex-col gap-3 overflow-hidden p-5"
        style={{
          width: CARD_W,
          height: CARD_H,
          insetInlineStart: CARD_BLEED,
          top: CARD_BLEED,
          borderRadius: CARD_RADIUS,
          background: frame.gradient,
          color: frame.token.ink,
          outline: `${frame.edgeWidth}px solid ${frame.token.edge}`,
          outlineOffset: -frame.edgeWidth,
        }}
      >
        <div className="type-caption font-semibold uppercase tracking-wider opacity-75">
          {card.sportName}
          {card.season ? ` · ${card.season}` : ""}
        </div>
        <Section title={t("console.playerCard.back.tier")}>
          <div className="type-body-lg font-bold">
            {card.tier ? tierName(t, card.tier) : t("console.playerCard.back.noTier")}
          </div>
          {range && !hidden ? (
            <div className="type-small tabular-nums opacity-80">
              {range.max === null
                ? t("console.playerCard.back.rangeFrom", { min: range.min })
                : t("console.playerCard.back.range", { min: range.min, max: range.max })}
            </div>
          ) : null}
          {card.ratedAgainst ? (
            <div className="type-small opacity-80">
              {t("mobile.playerCard.card.ratedAgainst", { name: card.ratedAgainst })}
            </div>
          ) : null}
        </Section>
        {recent.length > 0 ? (
          <Section title={t("mobile.playerCard.history")}>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 type-small">
              {recent.slice(0, HISTORY_ROWS).map((h) => (
                <li key={h.seasonId} className="flex justify-between gap-2">
                  <span className="truncate" title={h.seasonName}>
                    {h.seasonName}
                  </span>
                  <span className="shrink-0 font-semibold">
                    {h.card.tier ? tierName(t, h.card.tier) : "—"}
                    {h.evolved
                      ? ` · ${t("console.playerCard.evolvedFrom", { from: tierName(t, h.evolved.from) })}`
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {specials.length > 0 ? (
          <Section title={t("mobile.playerCard.enrollment.specialCards")}>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 type-small">
              {specials.slice(0, SPECIAL_ROWS).map((s) => (
                <li key={s.id} className="truncate" title={specialLine(t, s)}>
                  <bdi dir="auto">{specialLine(t, s)}</bdi>
                </li>
              ))}
              {specials.length > SPECIAL_ROWS ? (
                <li className="opacity-75">
                  {t("console.playerCard.back.more", { count: specials.length - SPECIAL_ROWS })}
                </li>
              ) : null}
            </ul>
          </Section>
        ) : null}
        {!hidden && season && totals.length > 0 ? (
          <Section title={t("console.playerCard.back.season")}>
            <dl className="m-0 grid grid-cols-3 gap-x-3 gap-y-1">
              {totals.map(([field, label]) => (
                <div key={field}>
                  <dd className="m-0 font-[family-name:var(--font-display)] type-body-lg font-extrabold tabular-nums">
                    {season[field]}
                  </dd>
                  <dt className="type-caption opacity-75">
                    {field === "goals" ? scoreWord : t(label)}
                  </dt>
                </div>
              ))}
            </dl>
            {season.milestones.length > 0 ? (
              <ul className="m-0 flex list-none flex-wrap gap-x-3 p-0 type-caption font-semibold">
                {season.milestones.slice(0, 4).map((m) => (
                  <li key={`${m.kind}-${m.fixtureId}`}>{milestoneLabel(t, m.kind)}</li>
                ))}
              </ul>
            ) : null}
          </Section>
        ) : null}
        {hidden ? (
          <p className="m-0 mt-auto type-caption opacity-80">
            {hideNumbersUnderAge === null
              ? t("console.playerCard.back.numbersHidden")
              : t("console.playerCard.back.numbersHiddenAge", { age: hideNumbersUnderAge })}
          </p>
        ) : null}
      </div>
    </section>
  );
}
