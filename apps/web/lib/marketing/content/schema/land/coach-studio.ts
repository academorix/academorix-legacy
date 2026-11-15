/**
 * New section types of the "coach-studio" area of the 2026-11 redesign (the Coach Studio page,
 * `/product/coach-studio`, boards LandCoachStudioShowcase and LandCoachStudioP1–P4). Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; mirrored in `apps/studio/schemaTypes/sections/land/coach-studio.ts` and
 * drawn by `apps/web/components/land/sections/coach-studio/`.
 *
 * Loops: where a board plays a self-running animation, the page shows the board's frames as
 * pictures that cross-fade in turn (CSS opacity only, still under reduced motion), with a pause
 * switch. The first frame is the still; its `alt` describes the whole loop.
 */
import type { Cta, SectionBase } from "../core";
import type { ProductShot, ShipStatus } from "../land";

/** A short loop of product-shot frames, played in turn. */
export interface StudioLoop {
  /** The frames, in order. The first is the still (reduced motion) and carries the loop's alt text. */
  frames: ProductShot[];
  /** Seconds each frame shows (4 by default). */
  seconds?: number;
  /** One sentence beside the pause switch ("The board plays its three steps, then starts again."). */
  note?: string;
}

/** The words of a loop's pause switch. */
export interface StudioLoopWords {
  /** Accessible name of the switch and its word while the loop plays, e.g. "Pause". */
  pauseLabel: string;
  /** Its word while the loop is paused, e.g. "Play". */
  playLabel: string;
}

/** A programme colour: sport colours appear on tags only, never as the accent. */
export type StudioProgramme =
  | "team"
  | "aquatic"
  | "individual"
  | "academic"
  | "combat"
  | "youth"
  | "community";

/** A session plan as the boards draw it: the session, its blocks with minutes, the kit to set up. */
export interface StudioPlan {
  /** "Thu 19 Nov · 16:30 to 17:45". */
  date: string;
  /** The chip beside the date ("Fits the session"). */
  fit: string;
  blocks: {
    /** "16:30 to 16:45" (left out in the compact plan). */
    time?: string;
    /** "Warm-up". */
    label: string;
    /** "Rondo 5 v 2". */
    title: string;
    /** "15 min". */
    minutes: string;
  }[];
  /** "Equipment to set up". */
  kitLabel?: string;
  kit?: { count: string; label: string }[];
}

/** A match on the touchline as the boards draw it: score, event buttons and the log. */
export interface StudioMatch {
  /** "Football · match". */
  tag: string;
  /** Programme colour of the tag. */
  programme?: StudioProgramme;
  /** The live chip ("Live"). */
  live: string;
  /** "2nd half · 52:14". */
  clock?: string;
  home: string;
  homeNote?: string;
  away: string;
  awayNote?: string;
  homeScore: string;
  awayScore: string;
  /** The word between the scores ("to"). */
  to: string;
  /** The event buttons ("Goal, ours" …); the first is drawn as pressed. */
  events?: string[];
  log: { minute: string; text: string; note: string }[];
}

/** `studioHero` — the page's top: words, actions and the board on a tablet, playing its steps. */
export interface StudioHeroSection extends SectionBase, StudioLoopWords {
  _type: "studioHero";
  title: string;
  body: string;
  /** The hero's actions; a link that jumps down the page (`#try`) is drawn as a quiet link. */
  ctas?: Cta[];
  /** A quiet link beside the actions ("See it by sport"). */
  link?: { label: string; href: string };
  loop: StudioLoop;
}

/** `studioSurfaces` — every sport's surface: words and checks beside the surfaces, which play in turn. */
export interface StudioSurfacesSection extends SectionBase, StudioLoopWords {
  _type: "studioSurfaces";
  checks?: string[];
  /** Accessible name of the surface picker ("Surface"). */
  pickerLabel: string;
  surfaces: {
    /** Stable id (`pitch`, `court`, …). */
    key: string;
    /** "Pitch". */
    title: string;
    /** The sports drawn on it ("Football, handball"). */
    body: string;
    shot: ProductShot;
  }[];
  /** Seconds each surface shows (3 by default). */
  seconds?: number;
}

/** One day of the coach's week: a picture, a session plan or a match. */
export interface StudioWeekCell {
  /** "Mon". */
  day: string;
  /** "Draw". */
  step: string;
  title: string;
  body: string;
  /** A board (`detail`) or the athlete's app (`phone`, cut by the card). */
  shot?: ProductShot;
  plan?: StudioPlan;
  match?: StudioMatch;
  /** Columns of 12 the card takes on a wide screen (7 or 5). */
  span?: number;
}

/** `studioWeek` — the coach's week as a bento of four days. */
export interface StudioWeekSection extends SectionBase {
  _type: "studioWeek";
  cells: StudioWeekCell[];
}

/** `studioLive` — words beside a loop in a browser window (two coaches on one board). */
export interface StudioLiveSection extends SectionBase, StudioLoopWords {
  _type: "studioLive";
  title: string;
  checks?: string[];
  loop: StudioLoop;
}

/** Where a drill comes from: the coach's own, the academy's shared set, Academorix's starter set. */
export type StudioDrillKind = "mine" | "academy" | "starter";

/** `studioDrills` — the drill wall: cards drawn from each drill's own board. */
export interface StudioDrillsSection extends SectionBase {
  _type: "studioDrills";
  /** Words of the source chips. */
  kinds: Record<StudioDrillKind, string>;
  items: {
    title: string;
    /** "Tactical · 20 min · U10 to U14". */
    meta: string;
    /** Sport registry key; its name comes from the sport's page. */
    sport: string;
    /** Programme colour of the sport tag (`team`, `aquatic`, `academic`, `combat` …). */
    programme: StudioProgramme;
    kind: StudioDrillKind;
    shot: ProductShot;
  }[];
  /** The line under the wall. */
  note?: string;
}

/** `studioLine` — one line through the week: four stops from the board to match day. */
export interface StudioLineSection extends SectionBase {
  _type: "studioLine";
  stops: {
    title: string;
    body: string;
    /** What passes on to the next stop ("Kept in the plan"). */
    hand: string;
    shot?: ProductShot;
    plan?: StudioPlan;
    match?: StudioMatch;
  }[];
}

/** `studioSandbox` — a demo board to try on the page: drag players, change the pass, press Play. */
export interface StudioSandboxSection extends SectionBase {
  _type: "studioSandbox";
  title: string;
  checks?: string[];
  /** The empty pitch the tokens stand on. */
  pitch: ProductShot;
  /** Accessible name of the board ("Demo board"). */
  boardLabel: string;
  /** Accessible name of the tool bar ("Demo board tools"). */
  toolsLabel: string;
  tools: {
    move: string;
    arrow: string;
    add: string;
    play: string;
    stop: string;
    reset: string;
  };
  /** The hint beside a player until it is moved ("Drag me"). */
  hint: string;
  /** A player's name: `{n}` is the shirt number ("Number {n}"). */
  player: string;
  /** An opponent's name: `{n}` is the letter ("Opponent {n}"). */
  opponent: string;
  /** How to move a player without a mouse ("Drag, or use the arrow keys"). */
  moveHelp: string;
  /** Name of the handle at the end of the pass ("End of the pass"). */
  arrowEnd: string;
  /** The line under the board ("Demo only …"). */
  note?: string;
}

/** `studioSeason` — the season plan: the term by week and phase (shown with its status). */
export interface StudioSeasonSection extends SectionBase {
  _type: "studioSeason";
  title: string;
  body: string;
  status?: ShipStatus;
  /** Accessible name of the plan picture. */
  label: string;
  /** "U12 Girls · term 1". */
  team: string;
  /** "Weeks 9 to 15". */
  range: string;
  weeks: { week: string; title: string; phase?: boolean }[];
  /** "Phase: pressing and transitions, weeks 11 to 14". */
  phaseNote?: string;
}

/** What a showcase tile shows (it picks the tile's drawing). */
export type StudioTileKind =
  | "formations"
  | "layers"
  | "setPieces"
  | "plan"
  | "surfaces"
  | "comments"
  | "export"
  | "shared"
  | "live";

/** The formations tile: shape chips that move the players on the pitch, and the shape cards. */
export interface StudioFormations {
  /** Accessible name of the chip group ("Formation on the board"). */
  label: string;
  /** The shapes, in order; the first is chosen. `key` is the drawing's id: `332`, `323`, `2321`. */
  options: { key: string; label: string }[];
  /** Accessible name of the pitch: `{shape}` is the chosen shape ("The team in a {shape}"). */
  boardLabel: string;
  /** Heading of the cards beside the pitch ("9 v 9 shapes"). */
  listLabel: string;
  cards: { title: string; source: string; use: string }[];
}

/** One tile of the showcase grid. */
export interface StudioShowcaseTile {
  _key: string;
  kind: StudioTileKind;
  /** The small label over the title ("Formations"). */
  kicker: string;
  title: string;
  body: string;
  /** Takes two columns of three on a wide screen. */
  wide?: boolean;
  status?: ShipStatus;
  /** Small tags under the words ("Corner", "Free kick" …). */
  tags?: string[];
  /** The tile's picture (a fragment captured from the board; `phone` for the player's app). */
  shot?: ProductShot;
  /** The same picture in the dark theme, for a picture drawn in the page's own (light) theme. */
  shotDark?: ProductShot;
  formations?: StudioFormations;
}

/** The hero playback's words: three steps over twelve seconds. */
export interface StudioPlayback extends StudioLoopWords {
  /** Accessible name of the playback controls ("Playback of the drill"). */
  label: string;
  /** The step chips, in order ("1 · 0 s", "2 · 4 s", "3 · 8 s"). */
  steps: string[];
  /** Accessible name of the scrubber ("Position in the drill"). */
  scrubLabel: string;
  /** The length beside the scrubber ("12 s"). */
  length: string;
  /** The label beside the selected player on the board ("Maya H. · No. 4"). */
  pill: string;
}

/**
 * `studioShowcase` — Coach Studio at a glance (board LandCoachStudioShowcase): the head, the editor
 * in a browser frame playing a drill's three steps, then a grid of tiles, one per part of the
 * editor. On the Coach Studio page it is the hero (`hero`: the title is the page's h1).
 */
export interface StudioShowcaseSection extends SectionBase {
  _type: "studioShowcase";
  title: string;
  /** The page's top: the title is the h1. */
  hero?: boolean;
  /** Quiet links beside the head ("Try the board", "See it by sport"). */
  links?: { label: string; href: string }[];
  /** The editor around the board (the board itself is drawn on top and plays). Its alt describes the playback. */
  editor: ProductShot;
  /** The line under the editor. */
  caption?: string;
  playback: StudioPlayback;
  tiles: StudioShowcaseTile[];
}

export type LandCoachStudioSection =
  | StudioShowcaseSection
  | StudioHeroSection
  | StudioSurfacesSection
  | StudioWeekSection
  | StudioLiveSection
  | StudioDrillsSection
  | StudioLineSection
  | StudioSandboxSection
  | StudioSeasonSection;
