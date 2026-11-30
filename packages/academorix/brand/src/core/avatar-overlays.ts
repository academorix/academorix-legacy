/**
 * What sits around a character without being part of it (`apps/academorix/docs/src/internal/standards/ui.md`, "Avatars"):
 *
 * - **Seasonal themes**: a background, a few shapes behind the bust, a small prop in a top
 *   corner (never over the face) and a ring. *When* a theme shows is decided in
 *   `@academorix/domain` (`activeAvatarSeason`: date windows, the academy's setting, the
 *   person's own switch); this file only draws the one it is given.
 * - **Badges**: a ring frame and a corner ribbon (a roundel with a glyph, bottom corner).
 *   *Who* has earned one is decided by the caller from data it may already see.
 *
 * Themes carry no flag, emblem, script or religious text: national days are confetti in the
 * national colours, Ramadan and Eid a crescent and a lantern. Colours are literal: they are the
 * same in both styles and in light and dark.
 */
import { C, E, L, P, R, type AvatarSpec, type AvatarTone } from "./avatar-parts";

const FULL = { at: "full" } as const;
const SMALL = { at: "small" } as const;

export type AvatarSeason =
  | "new-year"
  | "anniversary"
  | "uae-national-day"
  | "saudi-national-day"
  | "ramadan"
  | "eid"
  | "season-kickoff"
  | "halloween"
  | "winter-holidays";

export interface AvatarSeasonDef {
  /** Replaces the person's background while the theme shows; absent = keep theirs. */
  bg?: AvatarTone;
  /** Behind the bust. */
  back: readonly AvatarSpec[];
  /** Over the bust, in the top corners. */
  front: readonly AvatarSpec[];
  /** The ring's colour. */
  ring: string;
}

const dots = (
  points: readonly [number, number, number, string][],
  x: { at?: "full" | "small" } = FULL,
): AvatarSpec[] => points.map(([cx, cy, r, fill]) => C(cx, cy, r, fill as `#${string}`, x));

/** Confetti in up to four colours, kept to the edges so the face stays clear. */
const confetti = (colours: readonly string[]): AvatarSpec[] => {
  const spots: readonly [number, number, number][] = [
    [44, 96, 11],
    [84, 44, 9],
    [30, 190, 9],
    [66, 250, 11],
    [330, 40, 10],
    [366, 110, 11],
    [352, 206, 9],
    [322, 262, 11],
    [130, 24, 8],
    [262, 22, 9],
  ];
  return spots.map(([cx, cy, r], i) =>
    i % 3 === 2
      ? R(cx - r, cy - r / 2, r * 2, r, 2, colours[i % colours.length] as `#${string}`, {
          transform: `rotate(${i * 37} ${cx} ${cy})`,
          at: i < 8 ? undefined : "full",
        })
      : C(cx, cy, r, colours[i % colours.length] as `#${string}`, i < 8 ? {} : FULL),
  );
};

const star = (cx: number, cy: number, r: number, fill: `#${string}`, x = {}): AvatarSpec => {
  const k = r * 0.3;
  return P(
    `M${cx} ${cy - r}L${cx + k} ${cy - k}L${cx + r} ${cy}L${cx + k} ${cy + k}L${cx} ${cy + r}L${cx - k} ${cy + k}L${cx - r} ${cy}L${cx - k} ${cy - k}Z`,
    fill,
    x,
  );
};

const crescent = (cx: number, cy: number, r: number, fill: `#${string}`): AvatarSpec =>
  P(
    `M${cx + r * 0.5} ${cy - r * 0.87}A${r} ${r} 0 1 0 ${cx + r * 0.5} ${cy + r * 0.87}A${r * 0.78} ${r * 0.78} 0 1 1 ${cx + r * 0.5} ${cy - r * 0.87}Z`,
    fill,
  );

const GOLD = "#f2c230";
const GOLD_DEEP = "#c9961a";

export const AVATAR_SEASONS: Readonly<Record<AvatarSeason, AvatarSeasonDef>> = {
  // A burst and confetti.
  "new-year": {
    back: confetti([GOLD, "#ffffff", "#2b8fd9", "#e8508a"]),
    front: [
      ...[0, 45, 90, 135, 180, 225, 270, 315].map((a) =>
        L("M338 62V30", GOLD, 9, { transform: `rotate(${a} 338 76)` }),
      ),
      C(338, 76, 9, "#ffffff"),
    ],
    ring: GOLD,
  },
  // The academy's own founding day: bunting and a star.
  anniversary: {
    back: [
      L("M-6 18Q200 70 406 18", "#1a2213", 4, FULL),
      ...[
        [34, 28, "#3a7411"],
        [86, 40, GOLD],
        [314, 40, GOLD],
        [366, 28, "#3a7411"],
      ].map(([x, y, fill]) =>
        P(
          `M${(x as number) - 18} ${y}L${(x as number) + 18} ${y}L${x} ${(y as number) + 40}Z`,
          fill as `#${string}`,
        ),
      ),
    ],
    front: [star(338, 96, 34, GOLD), star(338, 96, 15, "#ffffff", FULL)],
    ring: "#3a7411",
  },
  // National days: confetti in the national colours. Never the flag or an emblem.
  "uae-national-day": {
    back: confetti(["#00732f", "#ef3340", "#ffffff", "#1a1a1a"]),
    front: [star(340, 70, 30, "#00732f"), star(340, 70, 13, "#ffffff", FULL)],
    ring: "#00732f",
  },
  "saudi-national-day": {
    back: confetti(["#006c35", "#ffffff", "#006c35", "#8fd3a8"]),
    front: [star(340, 70, 30, "#006c35"), star(340, 70, 13, "#ffffff", FULL)],
    ring: "#006c35",
  },
  // A night sky, a crescent and a lantern.
  ramadan: {
    bg: { light: "#6f86d6", base: "#4a5fb0", deep: "#33448c" },
    back: [
      ...dots([
        [52, 64, 5, "#ffffff"],
        [96, 30, 4, "#ffffff"],
        [40, 170, 4, "#ffffff"],
        [364, 150, 5, "#ffffff"],
        [300, 22, 4, "#ffffff"],
      ]),
    ],
    front: [
      crescent(334, 74, 40, GOLD),
      L("M60 0V40", GOLD_DEEP, 5),
      P(
        "M40 58C40 46 50 38 60 38C70 38 80 46 80 58V96C80 106 72 112 60 112C48 112 40 106 40 96Z",
        GOLD,
      ),
      R(50, 60, 20, 34, 8, "#fff6cf", FULL),
      R(46, 108, 28, 10, 4, GOLD_DEEP, FULL),
    ],
    ring: GOLD,
  },
  // A crescent, a star and a string of lights.
  eid: {
    back: [
      L("M-6 14Q200 62 406 14", "#1a2213", 4, FULL),
      ...dots(
        [
          [40, 28, 11, GOLD],
          [92, 40, 11, "#ffffff"],
          [308, 40, 11, "#ffffff"],
          [360, 28, 11, GOLD],
        ],
        {},
      ),
    ],
    front: [crescent(328, 96, 36, GOLD), star(352, 92, 16, "#ffffff"), star(60, 100, 22, GOLD)],
    ring: GOLD,
  },
  // The first weeks of a season: a pennant and chevrons.
  "season-kickoff": {
    back: [
      P("M0 0H86L0 86Z", "#3a7411", { opacity: 0.9 }),
      P("M0 104L104 0H138L0 138Z", "#3a7411", { opacity: 0.45, at: "full" }),
    ],
    front: [
      L("M318 30V124", "#1a2213", 8),
      P("M322 34L384 56L322 80Z", "#1a2213"),
      P("M322 44L360 56L322 70Z", "#b8f34d", FULL),
    ],
    ring: "#3a7411",
  },
  // Opt-in only: a pumpkin on a dusk sky.
  halloween: {
    bg: { light: "#ffd08a", base: "#f7a23b", deep: "#ec7f1c" },
    back: [
      P(
        "M300 40C312 26 326 34 332 44C338 34 352 26 364 40C352 40 346 50 344 58C338 52 326 52 320 58C318 50 312 40 300 40Z",
        "#3b1f5e",
      ),
      P(
        "M28 150C38 138 50 144 55 152C60 144 72 138 82 150C72 150 67 158 65 164C60 160 50 160 45 164C43 158 38 150 28 150Z",
        "#3b1f5e",
        FULL,
      ),
    ],
    front: [
      L("M64 36V52", "#3a7411", 8),
      E(64, 84, 42, 34, "#e8641a"),
      E(64, 84, 20, 34, "#f58a2e", FULL),
      P("M44 76L56 76L50 88Z", "#3b1f5e", FULL),
      P("M72 76L84 76L78 88Z", "#3b1f5e", FULL),
      L("M48 100Q64 110 80 100", "#3b1f5e", 5, FULL),
    ],
    ring: "#5b2a86",
  },
  // Opt-in only: snow.
  "winter-holidays": {
    bg: { light: "#f1f9ff", base: "#cfe6f6", deep: "#a9d1ec" },
    back: [
      ...dots(
        [
          [40, 60, 9, "#ffffff"],
          [80, 140, 7, "#ffffff"],
          [30, 230, 9, "#ffffff"],
          [360, 190, 8, "#ffffff"],
          [300, 250, 7, "#ffffff"],
          [120, 26, 6, "#ffffff"],
        ],
        {},
      ),
    ],
    front: [
      ...[0, 60, 120].map((a) =>
        L("M338 34V118", "#ffffff", 9, { transform: `rotate(${a} 338 76)` }),
      ),
      ...[0, 60, 120].map((a) =>
        L("M338 34V118", "#3f8fc4", 3, { transform: `rotate(${a} 338 76)`, at: "full" }),
      ),
      C(338, 76, 8, "#3f8fc4", SMALL),
    ],
    ring: "#3f8fc4",
  },
};
export const AVATAR_SEASON_NAMES = Object.keys(AVATAR_SEASONS) as AvatarSeason[];

// ── Badges ───────────────────────────────────────────────────────────────────────────────────

export type AvatarBadge =
  | "captain"
  | "player-of-the-week"
  | "perfect-attendance"
  | "new-joiner"
  | "birthday"
  | "champion";

export interface AvatarBadgeDef {
  /** The ring frame and the ribbon's roundel. */
  colour: string;
  /** The glyph on the roundel, drawn about (0, 0) within ±26; dropped under 40 px. */
  glyph: readonly AvatarSpec[];
}

/** Where the corner ribbon sits on the 400 canvas, and how big its roundel is. */
export const AVATAR_BADGE_SLOT = { cx: 324, cy: 316, r: 58 } as const;

export const AVATAR_BADGES: Readonly<Record<AvatarBadge, AvatarBadgeDef>> = {
  // The armband letter.
  captain: {
    colour: "#1a2213",
    glyph: [L("M17 -15A24 24 0 1 0 17 15", "#b8f34d", 11)],
  },
  // A star.
  "player-of-the-week": {
    colour: "#e0a400",
    glyph: [P("M0 -28L8 -10L28 -8L13 5L18 25L0 14L-18 25L-13 5L-28 -8L-8 -10Z", "#ffffff")],
  },
  // A tick.
  "perfect-attendance": {
    colour: "#2f9e44",
    glyph: [L("M-20 2L-6 16L21 -13", "#ffffff", 11)],
  },
  // A sprout.
  "new-joiner": {
    colour: "#2b8fd9",
    glyph: [
      L("M0 26V-2", "#ffffff", 8),
      P("M0 -2C-22 -2 -28 -18 -26 -28C-10 -30 0 -20 0 -2Z", "#ffffff"),
      P("M0 6C18 6 26 -6 25 -16C10 -18 0 -8 0 6Z", "#ffffff"),
    ],
  },
  // A candle.
  birthday: {
    colour: "#e8508a",
    glyph: [
      R(-8, -6, 16, 32, 4, "#ffffff"),
      P("M0 -30C8 -20 8 -12 0 -10C-8 -12 -8 -20 0 -30Z", "#ffd75e"),
    ],
  },
  // A crown.
  champion: {
    colour: "#6d3bd1",
    glyph: [P("M-26 20L-28 -16L-12 0L0 -22L12 0L28 -16L26 20Z", "#ffd75e")],
  },
};
export const AVATAR_BADGE_NAMES = Object.keys(AVATAR_BADGES) as AvatarBadge[];

/** The ribbon tails under the roundel (dropped under 40 px). */
export const AVATAR_BADGE_TAILS: readonly [string, string] = [
  "M-34 30L-44 80L-22 68L-6 82L2 40Z",
  "M34 30L44 80L22 68L6 82L-2 40Z",
];
