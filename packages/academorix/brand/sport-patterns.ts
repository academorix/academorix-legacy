/**
 * Sport surface patterns — pitch lines, lane ropes, court lines, mat grid, track, floor —
 * as SVG path data in the pictogram grammar (24 grid, square caps, miter joins) on a
 * 480×240 canvas (20 × 10 grid cells). Ported from the landing's `sport-pattern.tsx` so web,
 * console and native draw the same thing.
 *
 * Render stroke-only in `currentColor` (or a muted role), `fill="none"`, square caps, miter
 * joins, `vector-effect: non-scaling-stroke`, `preserveAspectRatio="xMidYMid slice"`, decorative
 * (hidden from assistive tech). The sport changes the pattern, never the palette.
 */

export type SportPatternKey =
  | "pitch"
  | "lanes"
  | "tennisCourt"
  | "basketballCourt"
  | "mat"
  | "track"
  | "floor"
  | "grid";

/** One stroked layer: path data plus an optional dash array and opacity. */
export interface PatternLayer {
  d: string;
  dash?: string;
  opacity?: number;
}

export const SPORT_PATTERN_VIEWBOX = { width: 480, height: 240 } as const;

export const SPORT_PATTERNS: Readonly<Record<SportPatternKey, readonly PatternLayer[]>> = {
  pitch: [
    {
      d: "M12 12h456v216h-456z M240 12v216 M204 120a36 36 0 1 0 72 0a36 36 0 1 0 -72 0z M12 60h72v120h-72z M12 92h24v56h-24z M396 60h72v120h-72z M444 92h24v56h-24z M84 96a36 36 0 0 1 0 48M396 96a36 36 0 0 0 0 48 M238 120h4M58 118v4M422 118v4",
    },
  ],
  lanes: [
    {
      d: "M12 12h456v216h-456z",
    },
    {
      d: "M12 24h456",
      dash: "8 8",
    },
    {
      d: "M12 72h456",
      dash: "8 8",
    },
    {
      d: "M12 120h456",
      dash: "8 8",
    },
    {
      d: "M12 168h456",
      dash: "8 8",
    },
    {
      d: "M12 216h456",
      dash: "8 8",
    },
    {
      d: "M60 48h360M60 40v16M420 40v16M60 96h360M60 88v16M420 88v16M60 144h360M60 136v16M420 136v16M60 192h360M60 184v16M420 184v16",
    },
    {
      d: "M72 12v216M408 12v216",
      dash: "2 10",
    },
  ],
  tennisCourt: [
    {
      d: "M12 12h456v216h-456z M12 36h456M12 204h456 M132 36v168M348 36v168M132 120h216 M12 116v8M468 116v8",
    },
    {
      d: "M240 12v216",
      dash: "4 4",
    },
  ],
  basketballCourt: [
    {
      d: "M12 12h456v216h-456z M240 12v216 M210 120a30 30 0 1 0 60 0a30 30 0 1 0 -60 0z M12 84h96v72h-96z M372 84h96v72h-96z M108 96a24 24 0 0 1 0 48M372 96a24 24 0 0 0 0 48 M12 32h60a96 96 0 0 1 0 176H12M468 32h-60a96 96 0 0 0 0 176h60",
    },
  ],
  mat: [
    {
      d: "M12 12h456v216h-456z",
    },
    {
      d: "M12 12v216M60 12v216M108 12v216M156 12v216M204 12v216M252 12v216M300 12v216M348 12v216M396 12v216M444 12v216M12 12h456M12 60h456M12 108h456M12 156h456M12 204h456",
      opacity: 0.5,
    },
    {
      d: "M144 48h192v144h-192zM216 120h16M248 120h16",
    },
  ],
  track: [
    {
      d: "M120 12h240a108 108 0 0 1 108 108v0a108 108 0 0 1 -108 108h-240a108 108 0 0 1 -108 -108v0a108 108 0 0 1 108 -108z M120 28h240a92 92 0 0 1 92 92v0a92 92 0 0 1 -92 92h-240a92 92 0 0 1 -92 -92v0a92 92 0 0 1 92 -92z M120 44h240a76 76 0 0 1 76 76v0a76 76 0 0 1 -76 76h-240a76 76 0 0 1 -76 -76v0a76 76 0 0 1 76 -76z M120 60h240a60 60 0 0 1 60 60v0a60 60 0 0 1 -60 60h-240a60 60 0 0 1 -60 -60v0a60 60 0 0 1 60 -60z M120 76h240a44 44 0 0 1 44 44v0a44 44 0 0 1 -44 44h-240a44 44 0 0 1 -44 -44v0a44 44 0 0 1 44 -44z M300 12v64M300 164v64",
    },
    {
      d: "M180 12v64",
      dash: "4 4",
    },
  ],
  floor: [
    {
      d: "M132 12h216v216h-216z M12 60h96M12 180h96M372 120h96",
    },
    {
      d: "M144 24h192v192h-192z",
      dash: "6 6",
    },
    {
      d: "M144 24l192 192M336 24L144 216",
      opacity: 0.5,
    },
  ],
  grid: [
    {
      d: "M24 0v240M48 0v240M72 0v240M96 0v240M120 0v240M144 0v240M168 0v240M192 0v240M216 0v240M240 0v240M264 0v240M288 0v240M312 0v240M336 0v240M360 0v240M384 0v240M408 0v240M432 0v240M456 0v240M0 24h480M0 48h480M0 72h480M0 96h480M0 120h480M0 144h480M0 168h480M0 192h480M0 216h480",
      opacity: 0.4,
    },
  ],
};

/** Stroke width in pattern units for a rendered height (keeps lines ~1px on small cards). */
export function patternStroke(renderedHeight: number): number {
  return Math.max(1, Math.round((240 / Math.max(renderedHeight, 1)) * 10) / 10);
}

/**
 * A sport's pattern as a `data:` SVG, for CSS textures (the holo player card's pattern and shine
 * layers, HeroUI Pro `HoloCard` `patternSrc`). `color` must be a literal colour: CSS variables do
 * not resolve inside a data URI. Moved from the console's card preview so the console and the
 * website dress the same card (owner, 28 Nov, round 2).
 */
export function sportPatternDataUri(pattern: SportPatternKey, color: string): string {
  const { width: w, height: h } = SPORT_PATTERN_VIEWBOX;
  const paths = SPORT_PATTERNS[pattern]
    .map(
      (l) =>
        `<path d="${l.d}"${l.dash ? ` stroke-dasharray="${l.dash}"` : ""}${l.opacity !== undefined ? ` stroke-opacity="${l.opacity}"` : ""}/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter">${paths}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
