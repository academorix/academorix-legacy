/**
 * The holo player card on the website (ui.md 5g.11 "Holo player cards", owner round 2: the coaching
 * hero and the dark player-card band drew flat gradient cards): the app's own holo card, HeroUI Pro
 * `HoloCard` dressed by `holoCardDress` from `@academorix/brand/card-frames`, the dressing the
 * console's card preview takes, so both draw the same card. The face comes from the sport registry
 * through the kit's `playerCardView` (sport, tier, figure, stats, name); every word is the content's
 * (the website dictionary); the sentence a screen reader hears is the card's own.
 *
 * Owner round 4: a holo card stands in a captured scene in the place of the flat card it replaces
 * (`./holo-shot`), so the rest of the scene (the belt ladder, the certificate, Card Studio, "Who
 * sees what") stays. The texture's literal colour follows the theme the card stands on: a fixed
 * band ("dark" on Night) or the visitor's own (`"page"`, next-themes' resolved theme).
 *
 * Motion: HoloCard tilts and lights on the pointer; it stops under reduced motion
 * (styles/land/player-card.css). A server component; the shell is `./holo-card-client`.
 */
import { holoCardDress, type HoloCardBox, type TierFrameKey } from "@academorix/brand/card-frames";
import { SPORT_PATTERNS, type SportPatternKey } from "@academorix/brand/sport-patterns";
import { tierHasSheen } from "@academorix/domain";
import Image from "next/image";

import type { PlayerCardData, PlayerCardLabels } from "@/lib/marketing/content";

import { Pictogram } from "../brand/pictogram";
import { HoloShell } from "./holo-card-client";
import { playerCardView, type CardTier, type PlayerCardView } from "./player-card";

/** The card's box on the website: the console's face (260 × 380) a touch smaller, same shape. */
export const HOLO_BOX: HoloCardBox = { width: 248, height: 362, radius: 14, bleed: 18 };

/** The kit's tier names to the brand's frame keys ("elite" is the domain's "diamond"). */
const FRAME_OF: Record<CardTier, TierFrameKey | null> = {
  bronze: "bronze",
  silver: "silver",
  gold: "gold",
  elite: "diamond",
  none: null,
};

const isPattern = (p: string): p is SportPatternKey => Object.hasOwn(SPORT_PATTERNS, p);

/** The theme a card stands on: a band's fixed theme, or the visitor's own (`"page"`). */
export type HoloTheme = "light" | "dark" | "page";

/**
 * The brand's dressing and the sheen for one card, from its view. The dressing differs by theme only
 * in the texture's literal colour (a data URI cannot read a CSS variable), so both textures go to the
 * shell, which picks the one for the theme the card stands on.
 */
export function holoOf(view: PlayerCardView) {
  const frameKey = FRAME_OF[view.tier];
  const pattern = isPattern(view.pattern) ? view.pattern : "grid";
  const light = holoCardDress(frameKey, pattern, "light", HOLO_BOX);
  const dark = holoCardDress(frameKey, pattern, "dark", HOLO_BOX);
  return {
    dress: light,
    patterns: { light: light.patternSrc, dark: dark.patternSrc },
    sheen: tierHasSheen(frameKey),
  };
}

/** Bars cut on the lean, in the frame's edge colour: the tier's notches. */
function Notches({ n, color }: { n: number; color: string }) {
  if (!n) return null;
  return (
    <span aria-hidden="true" className="ld-holo-notch">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

/** One holo card: the face on the server, the tilt and light in the shell. */
export function HoloPlayerCard({
  card,
  labels,
  theme,
  eager,
}: {
  card: PlayerCardData;
  labels: PlayerCardLabels;
  /** The theme the card stands on: the texture's literal colour follows it. */
  theme: HoloTheme;
  /** Load the picture at once (a card in the first view). */
  eager?: boolean;
}) {
  const view = playerCardView(card, labels);
  const { dress, patterns, sheen } = holoOf(view);
  const edge = dress.frame.token.edge;
  return (
    <figure className="ld-holo" data-tier={view.tier}>
      <HoloShell dress={dress} patterns={patterns} sheen={sheen} theme={theme}>
        <div aria-hidden="true" className="ld-holo-face" style={{ color: dress.frame.token.ink }}>
          <div className="ld-holo-head">
            <Pictogram name={view.pictogram} size={18} />
            <span className="ld-holo-sport">{view.sportName}</span>
            <Notches color={edge} n={view.chip.bars} />
            <span className="ld-holo-tier">{view.chip.text}</span>
          </div>
          <div className="ld-holo-fig" data-fig={view.fig}>
            <b>{view.figure}</b>
            <small>{view.sub}</small>
          </div>
          <ul className="ld-holo-stats" data-n={view.stats.length}>
            {view.stats.slice(0, 6).map((s) => (
              <li key={s.abbr}>
                <b>{s.value}</b>
                <span>{s.abbr}</span>
              </li>
            ))}
          </ul>
          <div className="ld-holo-plate">
            <span className="ld-holo-port" style={{ outlineColor: edge }}>
              <Image
                unoptimized
                alt=""
                draggable={false}
                height={960}
                loading={eager ? "eager" : "lazy"}
                src={view.portrait}
                width={640}
              />
            </span>
            <span className="ld-holo-name">
              <b>{view.name}</b>
              <small>{view.group}</small>
            </span>
          </div>
        </div>
      </HoloShell>
      <figcaption className="sr-only">{view.sr}</figcaption>
    </figure>
  );
}
