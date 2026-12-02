/**
 * The one player card (PAGE-TYPES 15, the Player Card Lab standard,
 * `academorix-design-canvases/labs/player-card-lab.src.html`). One component everywhere on the site:
 * the five cards under "Every sport keeps its own score", the showcase in "A card worth earning"
 * and its shelf.
 *
 * Everything a card says about its sport comes from the sport registry (`@academorix/domain`): the
 * layout, the stat abbreviations and their spoken names, the overall (the average of the ratings),
 * the tier from the thresholds, the time format, the surface and the pictogram. The content holds
 * the athlete, the coach's values and the words. The server renders the whole card (front, back,
 * the sentence a screen reader hears); the client shell (`player-card-client.tsx`) only moves the
 * light, tilts the card and turns it over.
 *
 * The athlete stands in the sport's colour as a cut-out of their drawn 3D character (`/cast/char-*`;
 * the cast is fictional). A public page never shows a realistic generated child face (ACA-2814,
 * apps/academorix/docs/src/internal/standards/ui.md "Imagery"): the card ignores any `photo` in the
 * content, and an athlete with no character of their own shows the sport's pictogram instead of
 * borrowing someone else's face. One face per card, drawn once (no echo copy behind it). Never a
 * round avatar tile. The kit in those pictures carries the demo academy's shield-and-star crest; the
 * card's corner carries the Academorix A on its shield.
 */
import {
  CARD_CONFIGS,
  TIER_LABEL,
  formatSwimTime,
  overallRating,
  ratingTier,
  sport,
  type CardStatDef,
  type SportKey,
  type Tier,
} from "@academorix/domain";
import type { PictogramName } from "@academorix/brand/pictograms";
import Image from "next/image";
import type { CSSProperties } from "react";

import type {
  PlayerCardData,
  PlayerCardLabels,
  PlayerCardValue,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { BELT_ORDER } from "@/src/functions/marketing/sport-cards.function";

import { Pictogram } from "../brand/pictogram";
import { PlayerCardShell, type PlayerCardMode } from "./player-card-client";

/** The card's metal: a rating tier, or none (times, levels and belts). */
export type CardTier = "bronze" | "silver" | "gold" | "elite" | "none";

const TIER_KEY: Record<Tier, Exclude<CardTier, "none">> = {
  bronze: "bronze",
  silver: "silver",
  gold: "gold",
  diamond: "elite",
};
/** Notches cut in the frame's top edge, and bars on the tier chip: one for Bronze to four for Elite. */
const TIER_NOTCH: Record<CardTier, number> = { none: 0, bronze: 1, silver: 2, gold: 3, elite: 4 };

/** The cut-out pictures' size (every file in `/cast` is 640 × 960). */
const CAST_W = 640;
const CAST_H = 960;

/**
 * The cut-out a card draws: the athlete's drawn character, never a photo (ACA-2814). Anything that is
 * not a `char-<name>` file of the cast gives no picture, so a stored photo id cannot reach the page.
 *
 * @param character - the content's `character` ("char-zayd"), if any
 * @returns the public path of the character, or undefined (the card shows the sport's pictogram)
 */
export function castPortrait(character: string | undefined): string | undefined {
  return character && /^char-[a-z]+$/.test(character) ? `/cast/${character}.webp` : undefined;
}

/** One stat on the face: the value as printed, its abbreviation, and its name for a screen reader. */
export interface PlayerCardStat {
  value: string;
  abbr: string;
  name: string;
  /** Ladder cards: how full the stat's bar is (0 to 100). */
  pct?: number;
}

/** What one card shows, worked out on the server. */
export interface PlayerCardView {
  key: string;
  name: string;
  sport: string;
  sportName: string;
  pictogram: PictogramName;
  pattern: string;
  tier: CardTier;
  notch: number;
  /** "time": the big figure is a time and is drawn smaller. */
  fig: "num" | "time";
  figure: string;
  sub: string;
  tag: string;
  /** The tier chip: bars and the tier's name, or the card's own word ("Best times", "Level 4"). */
  chip: { bars: number; text: string };
  layout: "grid" | "ladder" | "statline";
  stats: PlayerCardStat[];
  line: PlayerCardStat[];
  belt?: string;
  /** The athlete's drawn character (`/cast/char-*.webp`); none: the sport's pictogram stands in. */
  portrait?: string;
  group: string;
  academy: string;
  back: {
    sportLine: string;
    bests: { label: string; value: string }[];
    next: string;
    sessions: string;
    pct: number;
    approved: string;
  };
  /** The sentence a screen reader hears for the card (front and back). */
  sr: string;
  /** Under the card on a shelf: "Gold · Football", "Swimming · best times". */
  pickLine: string;
}

const lower = (s: string) => s.charAt(0).toLocaleLowerCase("en") + s.slice(1);

/** A value as the card prints it, from the stat's definition in the sport's card config. */
function printValue(def: CardStatDef, layout: string, v: PlayerCardValue | undefined): string {
  if (!v) return "–";
  if (v.text !== undefined) return v.text;
  if (v.value === undefined) return "–";
  if (layout === "lane" || def.unit === "s") return formatSwimTime(v.value);
  if (def.unit === "%") return `${Math.round(v.value)}%`;
  if (def.unit === "m") return v.value.toFixed(2);
  if (def.source === "external") return v.value.toFixed(1);
  return String(v.value);
}

/** The view of one card, from the sport registry and the content. */
export function playerCardView(card: PlayerCardData, labels: PlayerCardLabels): PlayerCardView {
  const key = card.sport as SportKey;
  const config = CARD_CONFIGS[key] ?? CARD_CONFIGS.generic;
  const def = sport(key);
  const attributes = def.attributeSet.attributes;
  const byKey = new Map(card.values.map((v) => [v.key, v]));
  const nameOf = (s: CardStatDef) =>
    s.label ?? attributes.find((a) => a.key === s.key)?.label ?? s.abbr;

  // Ratings carry a tier (the overall against the age group); times, levels and belts do not.
  const rated = config.tiers.basis === "overall";
  const numeric = Object.fromEntries(
    card.values.flatMap((v) => (v.value === undefined ? [] : [[v.key, v.value] as const])),
  );
  const overall = rated ? (overallRating(key, numeric) ?? 0) : null;
  const tier: CardTier = overall === null ? "none" : TIER_KEY[ratingTier(overall)];
  const tierName = overall === null ? "" : TIER_LABEL[ratingTier(overall)];

  const timed = config.layout === "lane" || config.layout === "pbBoard";
  const first = config.stats[0];
  let figure: string;
  let chip: string;
  if (overall !== null) {
    figure = String(overall);
    chip = tierName;
  } else if (timed && first) {
    figure = printValue(first, config.layout, byKey.get(first.key));
    chip = labels.bestTimes;
  } else if (config.layout === "level") {
    figure = String(card.level ?? card.figure ?? "");
    chip = fill(labels.level, { level: card.level ?? "" });
  } else {
    figure = card.figure ?? "";
    chip = fill(labels.belt, { belt: card.belt ?? "" });
  }

  const stats: PlayerCardStat[] = config.stats.map((s) => {
    const v = byKey.get(s.key);
    const value =
      config.layout === "level" && v?.value !== undefined && s.total
        ? `${v.value}/${s.total}`
        : printValue(s, config.layout, v);
    return {
      value,
      abbr: s.abbr,
      name: nameOf(s),
      pct: config.layout === "ladder" ? Math.max(0, Math.min(100, v?.value ?? 0)) : undefined,
    };
  });
  const lineBy = new Map((card.line ?? []).map((v) => [v.key, v]));
  const line: PlayerCardStat[] = (config.line ?? []).map((s) => ({
    value: printValue(s, config.layout, lineBy.get(s.key)),
    abbr: s.abbr,
    name: nameOf(s),
  }));

  const sportName = def.name;
  const statsSpoken = [...stats, ...line].map((s) => `${s.name} ${s.value}`).join(", ");
  const front = rated
    ? fill(labels.srRating, {
        name: card.name,
        sport: lower(sportName),
        tier: tierName,
        figure,
        sub: card.sub,
        chip,
        stats: statsSpoken,
      })
    : fill(labels.srPlain, {
        name: card.name,
        sport: lower(sportName),
        figure,
        sub: card.sub,
        chip,
        stats: statsSpoken,
      });
  const sessions = fill(labels.sessions, { done: card.back.done, of: card.back.of });
  const approved = fill(labels.approved, { by: card.back.by });
  const back = fill(labels.srBack, {
    bests: card.back.bests.map((b) => `${b.label} ${b.value}`).join(", "),
    next: card.back.next,
    sessions,
    approved,
  });

  return {
    key: card.key,
    name: card.name,
    sport: key in CARD_CONFIGS ? key : "generic",
    sportName,
    pictogram: config.pictogram as PictogramName,
    pattern: config.pattern,
    tier,
    notch: TIER_NOTCH[tier],
    fig: timed ? "time" : "num",
    figure,
    sub: card.sub,
    tag: card.tag,
    chip: { bars: TIER_NOTCH[tier], text: chip },
    layout:
      config.layout === "ladder" ? "ladder" : config.layout === "statLine" ? "statline" : "grid",
    stats,
    line,
    belt: card.belt ? BELT_ORDER.find((b) => b.name === card.belt)?.color : undefined,
    portrait: castPortrait(card.character),
    group: card.group,
    academy: card.academy,
    back: {
      sportLine: `${sportName} · ${card.group}`,
      bests: card.back.bests,
      next: card.back.next,
      sessions,
      pct: card.back.of ? Math.round((card.back.done / card.back.of) * 100) : 0,
      approved,
    },
    sr: `${front} ${back}`,
    pickLine: rated ? `${tierName} · ${sportName}` : `${sportName} · ${lower(chip)}`,
  };
}

/** Bars cut on the lean: the tier chip's notches and the name plate's three speed bars. */
function Bars({ n }: { n: number }) {
  if (!n) return null;
  return (
    <i>
      {Array.from({ length: n }, (_, i) => (
        <s key={i} />
      ))}
    </i>
  );
}

/** The athlete as a cut-out: graded, lit by the sport's light, faded at the plate. */
function Cut({ src, eager }: { src: string; eager?: boolean }) {
  return (
    <Image
      unoptimized
      alt=""
      draggable={false}
      height={CAST_H}
      loading={eager ? "eager" : "lazy"}
      src={src}
      width={CAST_W}
    />
  );
}

/** The card's front: the picture. */
function Front({ v, eager }: { v: PlayerCardView; eager?: boolean }) {
  return (
    <div className="pc-face pc-front">
      <div className="pc-in">
        <div className="pc-ground" />
        <div className="pc-low" />
        <div className="pc-pat" />
        <div className="pc-foil" />
        <div className="pc-fig">
          <b>{v.figure}</b>
          <small>{v.sub}</small>
          <span className="pc-tier">
            <Bars n={v.chip.bars} />
            {v.chip.text}
          </span>
        </div>
        {v.portrait ? (
          <div className="pc-port">
            <Cut eager={eager} src={v.portrait} />
          </div>
        ) : (
          <div className="pc-port" data-mark="">
            <Pictogram className="pc-port-ic" name={v.pictogram} size={96} />
          </div>
        )}
        <div className="pc-head">
          <Pictogram className="pc-ic" name={v.pictogram} size={24} />
          <span className="pc-sport">{v.sportName}</span>
          <span className="pc-crest" />
        </div>
        {v.belt ? <div className="pc-belt" /> : null}
        <div className="pc-plate">
          <Bars n={3} />
          <b>{v.name}</b>
          <em>{v.tag}</em>
        </div>
        <div
          className="pc-stats"
          data-layout={v.layout === "grid" ? undefined : v.layout}
          data-n={v.stats.length}
        >
          {v.stats.map((s) => (
            <div key={s.abbr}>
              {v.layout === "ladder" ? <i style={{ "--v": `${s.pct}%` } as CSSProperties} /> : null}
              <b>{s.value}</b>
              <span>{s.abbr}</span>
            </div>
          ))}
          {v.line.length ? (
            <p className="pc-ln">
              {v.line.map((s) => (
                <i key={s.abbr}>
                  <b>{s.value}</b>
                  <span>{s.abbr}</span>
                </i>
              ))}
            </p>
          ) : null}
        </div>
        <div className="pc-foot">
          <span>{v.group}</span>
          <span>{v.academy}</span>
        </div>
        <div className="pc-sheen" />
        <div className="pc-key" />
        <div className="pc-frame" />
        <div className="pc-frame2" />
        <div className="pc-grain" />
      </div>
    </div>
  );
}

/** The card's back: what the family reads. */
function Back({ v, labels }: { v: PlayerCardView; labels: PlayerCardLabels }) {
  return (
    <div className="pc-face pc-back">
      <div className="pc-in">
        <div className="pc-ground" />
        <div className="pc-bk">
          <div>
            <h3>{v.name}</h3>
            <div className="pc-sub">{v.back.sportLine}</div>
          </div>
          <div>
            <div className="pc-lab">{labels.bests}</div>
            {v.back.bests.map((b) => (
              <div key={b.label} className="pc-li">
                <span>{b.label}</span>
                <b>{b.value}</b>
              </div>
            ))}
          </div>
          <div>
            <div className="pc-lab">{labels.next}</div>
            <div className="pc-quote">{v.back.next}</div>
          </div>
          <div>
            <div className="pc-lab">{v.back.sessions}</div>
            <div className="pc-bar">
              <i style={{ width: `${v.back.pct}%` }} />
            </div>
          </div>
          <div className="pc-ok">
            <i />
            <span>{v.back.approved}</span>
          </div>
        </div>
        <div className="pc-key" />
        <div className="pc-frame" />
        <div className="pc-frame2" />
        <div className="pc-grain" />
      </div>
    </div>
  );
}

/**
 * One player card. `mode` says what a press does: `turn` turns the card over (the default), `pick`
 * shows it on the stage it belongs to (a shelf). `stage` ties the card to the showcase stage around
 * it (`PlayerCardStageProvider`). Without JavaScript the card shows its front, lit from the upper
 * end corner, with every word in the HTML.
 */
export function PlayerCard({
  view,
  labels,
  width,
  mode = "turn",
  pickLabel,
  stage,
  eager,
  className,
}: {
  view: PlayerCardView;
  labels: PlayerCardLabels;
  /** The card's width in px; without it the page's CSS sets `--w` (320 by default). */
  width?: number;
  mode?: PlayerCardMode;
  /** A shelf card's button: "Show Zayd's football card". */
  pickLabel?: string;
  /** The card is the stage's card for this key (the stage controls its back and its wipe). */
  stage?: boolean;
  /** Load the pictures at once (a card in the first view). */
  eager?: boolean;
  className?: string;
}) {
  return (
    <PlayerCardShell
      belt={view.belt}
      cardKey={view.key}
      className={className}
      fig={view.fig}
      label={mode === "pick" ? (pickLabel ?? view.name) : fill(labels.turn, { name: view.name })}
      mode={mode}
      notch={view.notch}
      pattern={view.pattern}
      sport={view.sport}
      sr={view.sr}
      stage={stage}
      tier={view.tier}
      width={width}
    >
      <Front eager={eager} v={view} />
      <Back labels={labels} v={view} />
    </PlayerCardShell>
  );
}

/** A tier's metal as a small swatch (the tier ladder): its notches and its name. */
export function TierMetal({ tier, name }: { tier: Exclude<CardTier, "none">; name: string }) {
  return (
    <span aria-hidden="true" className="pc-metal" data-tier={tier}>
      <Bars n={TIER_NOTCH[tier]} />
      <b>{name}</b>
    </span>
  );
}

/** The tiers in order, with their display names from the registry. */
export const CARD_TIERS: readonly { tier: Exclude<CardTier, "none">; key: Tier; name: string }[] = (
  ["bronze", "silver", "gold", "diamond"] as const
).map((key) => ({ tier: TIER_KEY[key], key, name: TIER_LABEL[key] }));
