/**
 * New section types of the "platform" area of the 2026-11 redesign. Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; add it to the union below, mirror it in
 * `apps/studio/schemaTypes/sections/land/platform.ts` and give it a component in
 * `apps/web/components/land/sections/platform/`.
 *
 * The `/product` overview (LandProductOverview boards, canvas v43): its own hero with a tile per
 * capability, each tile showing one small product moment (`platformHero`), three statements under
 * it (`platformSays`), one band per group of capabilities with a card per capability page
 * (`platformGroup`), and the rows of short points for what follows launch and what is built in
 * everywhere (`platformChecklist`).
 *
 * Redesign (25 Nov, ACA-2306): every band of the overview has its own shape, told as one academy's
 * day and week: `platformIntroHero` (split hero with the areas as a constellation of links),
 * `platformPicture` (the console at 17:00 with two lifts), `platformNumbers` (counted numbers),
 * `platformDay` (the one auto-advancing showcase), `platformBento` (money), `platformStory` (people
 * and safety on a phone), `platformCoaching` (a card and a board in the chosen sport), `platformDuo`
 * (the family app and the academy site), `platformStack` (scale and platform as layers),
 * `platformChecklist` with `layout: "proof"`, and `platformIndex` (every capability). The older types
 * above stay renderable, so a dataset not yet re-imported still draws.
 */
import type { Cta, LinkRef, SectionBase } from "../core";
import type { ProductShot } from "../land";
import type { KanbanBoard } from "./modules";

/**
 * The glyph on a capability card's tile (a `@gravity-ui/icons` icon, or the brand AI mark for
 * `ai`). A key, so the Studio stores a plain string.
 */
export const PLATFORM_ICONS = [
  "calendar",
  "display",
  "personPlus",
  "dashboard",
  "upload",
  "power",
  "card",
  "book",
  "payroll",
  "plug",
  "tag",
  "receipt",
  "shieldCheck",
  "heart",
  "lock",
  "eye",
  "warning",
  "personCheck",
  "sealCheck",
  "comment",
  "shield",
  "target",
  "board",
  "cup",
  "video",
  "watch",
  "phone",
  "globe",
  "megaphone",
  "palette",
  "persons",
  "pin",
  "tree",
  "ai",
  "apps",
  "code",
  "database",
  "landmark",
  "bag",
] as const;
export type PlatformIcon = (typeof PLATFORM_ICONS)[number];

/**
 * A chip on a capability card, in the board's words: `coming` (not shipped, "Coming", "Medals
 * coming"), `beta`, `plan` (sold from a plan upward, "Business+") or `addon` ("Add-on").
 */
export interface PlatformChip {
  kind: "coming" | "beta" | "plan" | "addon";
  label: string;
}

/** A sample amount inside a drawn moment, in integer minor units (fils, cents). */
export interface PlatformAmount {
  minor: number;
  currency: string;
}

/**
 * A short value inside a drawn moment: a chip (`ok`, `new`, `plain`; `check` adds the tick) or
 * quiet words (`muted`).
 */
export interface PlatformPill {
  text: string;
  tone?: "ok" | "new" | "plain" | "muted";
  check?: boolean;
}

/** One article of sample stock (the Shop moments). */
export interface PlatformShopItem {
  _key?: string;
  name: string;
  price: PlatformAmount;
  /** "24 in stock". */
  note?: string;
}

/**
 * The small product moment a hero tile draws (light, sample data from the invented academy). One
 * shape per kind on the board:
 * `rows` (two lines: time, name, a chip or quiet words), `figure` (a big number or amount, its
 * unit, an optional bar, chip and note), `flow` (steps with counts), `spark` (rising bars and a
 * note), `shop` (three articles), `code` (a pickup code), `person` (a staff member with their
 * official photo), `level` (a level with its bar), `board` (a drawn session board), `bubble` (a
 * message and its chip), `chips` (words as chips and a note), `site` (a site sketch with its
 * button), `kpis` (two figures), `ai` (a prepared line and its draft chip), `tree` (an academy
 * and its branches), `toggles` (apps switched on and off).
 */
export type PlatformMoment =
  | {
      kind: "rows";
      rows: { _key?: string; time?: string; label: string; end: PlatformPill }[];
    }
  | {
      kind: "figure";
      value?: string;
      amount?: PlatformAmount;
      unit?: string;
      /** A bar under the figure, 0 to 100. */
      percent?: number;
      chip?: PlatformPill;
      note?: string;
    }
  | { kind: "flow"; steps: { _key?: string; value: string; label: string; on?: boolean }[] }
  | { kind: "spark"; heights: number[]; note: string }
  | { kind: "shop"; items: PlatformShopItem[] }
  | { kind: "code"; digits: string; note: string }
  | { kind: "person"; name: string; note: string; photo: string; photoLabel: string }
  | { kind: "level"; title: string; percent: number; note: string }
  | { kind: "board" }
  | { kind: "bubble"; text: string; chip: PlatformPill }
  | { kind: "chips"; chips: string[]; note: string }
  | { kind: "site"; button: string }
  | {
      kind: "kpis";
      kpis: { _key?: string; label: string; value?: string; amount?: PlatformAmount }[];
    }
  | { kind: "ai"; text: string; chip: PlatformPill }
  | { kind: "tree"; root: string; leaves: string[] }
  | { kind: "toggles"; toggles: { _key?: string; label: string; on: boolean }[] };

/**
 * One tile of the hero grid: a link to the capability's home page (none for a capability that
 * is still coming: the tile is drawn paler and is not a link), its glyph, an optional chip, the
 * drawn moment (wide screens) and the one-chip summary that stands in for it on a phone.
 */
export interface PlatformTile {
  _key?: string;
  title: string;
  href?: string;
  icon: PlatformIcon;
  chip?: PlatformChip;
  moment: PlatformMoment;
  summary: PlatformPill;
}

/**
 * `platformHero` — the overview's own hero: a label (`eyebrow`, then `eyebrowNote` after a dot),
 * the display line with its `titleMark` in the mark colour, the lede and the actions on the far
 * side, then a grid of tiles, one per capability.
 */
export interface PlatformHeroSection extends SectionBase {
  _type: "platformHero";
  title: string;
  eyebrowNote?: string;
  body: string;
  ctas: Cta[];
  /** The grid's accessible name ("Every capability, open any one"). */
  tilesLabel: string;
  tiles: PlatformTile[];
}

/** `platformSays` — three short statements in display type, each over a hairline. */
export interface PlatformSaysSection extends SectionBase {
  _type: "platformSays";
  /** The caption line over the statements ("Sample data from an invented academy, …"). */
  note?: string;
  items: { _key?: string; title: string; body: string }[];
}

/** One capability: a card that is a link to its home page. */
export interface PlatformCard {
  _key?: string;
  title: string;
  body: string;
  href: string;
  icon: PlatformIcon;
  chip?: PlatformChip;
}

/**
 * A capability drawn across the whole row under a group's cards (the Shop on the money band):
 * glyph and chip, title, a longer body, and its sample articles on the far side. A link only
 * when `href` is set.
 */
export interface PlatformWideCard {
  title: string;
  body: string;
  icon: PlatformIcon;
  href?: string;
  chip?: PlatformChip;
  items: PlatformShopItem[];
}

/**
 * `platformGroup` — one group of capabilities: a numbered label ("01 · Run the academy"), the
 * pain as the title, a lede on the far side, then a card per capability linking to its page.
 */
export interface PlatformGroupSection extends SectionBase {
  _type: "platformGroup";
  title: string;
  /** The words at the foot of each card ("Open"). */
  moreLabel: string;
  cards: PlatformCard[];
  wide?: PlatformWideCard;
}

/**
 * `platformChecklist` — rows of short points under a head, each row named on the reading-start
 * side. `mark` is the glyph before each point: `coming` (a clock: what follows launch) or `check`.
 */
export interface PlatformChecklistSection extends SectionBase {
  _type: "platformChecklist";
  title: string;
  mark: "coming" | "check";
  /**
   * How the rows are drawn. `proof`: three ruled columns side by side, the row's name in display
   * type over its points (the redesigned overview). Unset: the plain rows.
   */
  layout?: "proof";
  groups: { _key?: string; title: string; items: string[] }[];
}

/* ------------------------------------------------------------- the 25 Nov redesign (ACA-2306) */

/** One area of the page: a node of the hero's constellation, an anchor link to the area's band. */
export interface PlatformAreaLink {
  _key?: string;
  /** "01". */
  number: string;
  label: string;
  /** An anchor on this page ("#money"). */
  href: string;
  icon: PlatformIcon;
}

/** A line of a drawn card or screen: words, then a chip, quiet words or an amount. */
export interface PlatformLine {
  _key?: string;
  label: string;
  end?: PlatformPill;
  /** Drawn in place of `end`, through the money formatter. */
  amount?: PlatformAmount;
  /** The end chip is closed to the viewer (a lock before its words). */
  lock?: boolean;
}

/**
 * `platformIntroHero` — the overview's hero: the label, the display line with its marked word, the
 * lede, the tools it replaces (a before → after row, never struck through), the actions, and on the far side a
 * sample record card with the page's areas around it as links (the constellation, also the page's
 * jump nav).
 */
export interface PlatformIntroHeroSection extends SectionBase {
  _type: "platformIntroHero";
  title: string;
  eyebrowNote?: string;
  body: string;
  ctas: Cta[];
  /** The accessible name of the replaced tools' list ("What it replaces"). */
  replacedLabel: string;
  replaced: string[];
  /** The visible "after" chip of the before → after row ("Replaced by one record"). */
  replacedBy?: string;
  /** What a screen reader hears for each tool, `{tool}` the tool ("{tool}, replaced by one record"). */
  replacedItem?: string;
  /** The sample record in the middle of the constellation (no person's name). */
  record: {
    /** The card's accessible name ("One record, sample data"). */
    label: string;
    /** The short tag in the round badge ("U12"). */
    badge: string;
    title: string;
    note: string;
    rows: PlatformLine[];
  };
  /** The constellation's accessible name ("The six areas of the platform"). */
  areasLabel: string;
  areas: PlatformAreaLink[];
}

/** A part of the screen lifted out in front of it: over the top edge, or low on the start side. */
export interface PlatformLift {
  _key?: string;
  place: "top" | "start";
  shot: ProductShot;
}

/**
 * `platformPicture` — the panel picture band: a label (`eyebrow`), the title, a lede with the sample
 * caption (`note`), then one live console screen cut by the panel's foot with up to two lifts.
 */
export interface PlatformPictureSection extends SectionBase {
  _type: "platformPicture";
  title: string;
  note?: string;
  shot: ProductShot;
  lifts?: PlatformLift[];
}

/** `platformNumbers` — a strip of counted or published numbers, hairlines only. */
export interface PlatformNumbersSection extends SectionBase {
  _type: "platformNumbers";
  /** The strip's accessible name ("The platform in numbers"). */
  label: string;
  items: { _key?: string; value: string; label: string }[];
}

/** One tab of the day: a time, its caption, then the panel (title, line, link, drawn moment). */
export interface PlatformDayStep {
  _key?: string;
  /** A sample-day time ("16:30"). */
  time: string;
  /** The tab's caption ("Schedule and attendance"). */
  label: string;
  title: string;
  body: string;
  /** The capability's home page and the link's words. */
  href: string;
  link: string;
  moment: PlatformMoment;
}

/**
 * `platformDay` — a day at the academy: a tab per moment of the day, changing on its own (the page's
 * one showcase, 5g.11 carousel rules), then the area's other capabilities as links.
 */
export interface PlatformDaySection extends SectionBase {
  _type: "platformDay";
  title: string;
  /** The tab list's accessible name ("A day at the academy"). */
  tabsLabel: string;
  steps: PlatformDayStep[];
  /** "Also here". */
  alsoLabel?: string;
  also?: (LinkRef & { _key?: string })[];
}

/** What a bento tile draws under its words. */
export type PlatformBentoVisual =
  /** The site's one board pattern (kit/kanban). */
  | { kind: "board"; board: KanbanBoard }
  | { kind: "moment"; moment: PlatformMoment }
  /** A big figure ("4"). */
  | { kind: "figure"; value: string }
  /** A captured shop screen with priced articles beside it. */
  | { kind: "shop"; shot: ProductShot; items: PlatformShopItem[] };

/**
 * One tile of a bento: a link to the capability's page. `layout`: `hero` two columns and two rows,
 * `wide` two columns, `long` three columns, `small` one column.
 */
export interface PlatformBentoTile {
  _key?: string;
  layout: "hero" | "wide" | "long" | "small";
  title: string;
  body?: string;
  href: string;
  icon?: PlatformIcon;
  chip?: PlatformChip;
  /** A value chip in the tile's head ("Ledger in step"). */
  tag?: PlatformPill;
  visual?: PlatformBentoVisual;
}

/** `platformBento` — a group of capabilities as a bento of tiles, each with a real sample. */
export interface PlatformBentoSection extends SectionBase {
  _type: "platformBento";
  title: string;
  /** The words at the foot of a tile ("Open"). */
  moreLabel: string;
  tiles: PlatformBentoTile[];
}

/** A screen of the app drawn inside the phone frame (sample data, no person's name). */
export interface PlatformPhoneScreen {
  /** The small capitals over the title ("Pickup code"). */
  kicker: string;
  title: string;
  /** A one-time code, digit by digit, and its accessible name. */
  code?: string;
  codeLabel?: string;
  /** Steps done, as ticked chips (Code, Photo, Released). */
  steps?: string[];
  rows: PlatformLine[];
  note?: string;
  /** A button drawn at the foot (not a control). */
  button?: string;
  /** The app's tab bar, the first one current. */
  tabs?: string[];
}

/** One chapter of a story: a tab with its title and line, and the phone screen it shows. */
export interface PlatformChapter {
  _key?: string;
  title: string;
  body: string;
  screen: PlatformPhoneScreen;
}

/**
 * `platformStory` — the page's one inverse band: chapters as tabs on the start side, the phone in
 * the middle showing the chosen chapter's screen, the area's other capabilities as a list of checks.
 */
export interface PlatformStorySection extends SectionBase {
  _type: "platformStory";
  title: string;
  chaptersLabel: string;
  chapters: PlatformChapter[];
  /** The phone's accessible name ("The app, sample screens"). */
  phoneLabel?: string;
  /** The checks list's accessible name. */
  checksLabel: string;
  checks: PlatformCard[];
}

/** One sport of the coaching band: the sample position word and the card's sample values. */
export interface PlatformCoachingSport {
  _key?: string;
  /** Sport registry key. */
  sport: string;
  /** The sport's name on the picker, in the page's language ("Football"). */
  label: string;
  /** The sample value of the sport's position term ("Midfield", "Freestyle"). */
  position: string;
  /** Sample values, one per stat of the sport's card config, in its order (seconds for times). */
  values: number[];
}

/**
 * `platformCoaching` — a card that turns over and a Coach Studio board, in the sport the visitor
 * picks: stat abbreviations, the surface and the sport's words come from the sport registry.
 */
export interface PlatformCoachingSection extends SectionBase {
  _type: "platformCoaching";
  title: string;
  /** The sport picker's accessible name ("Show it in a sport"). */
  sportsLabel: string;
  sports: PlatformCoachingSport[];
  card: {
    /** The card's accessible name ("A sample player card, no name"). */
    label: string;
    level: string;
    /** The level bar, 0 to 100. */
    percent: number;
    skill: string;
    backTitle: string;
    backBody: string;
    backStats: { _key?: string; value: string; label: string }[];
  };
  /** The turn button's words. */
  turnLabel: string;
  /** The sport's words shown under the board, by terminology key, with their names. */
  terms: { _key?: string; key: "training" | "event" | "venue" | "squad"; label: string }[];
  /** The board's accessible name. */
  boardLabel: string;
  boardLink: LinkRef;
  cards: PlatformCard[];
}

/**
 * `platformDuo` — the family app and the academy site side by side: a phone screen, the site's
 * captured page, the enquiry's outcome in words under it, then the area's other capabilities.
 */
export interface PlatformDuoSection extends SectionBase {
  _type: "platformDuo";
  title: string;
  /** The phone's accessible name. */
  phoneLabel: string;
  phone: PlatformPhoneScreen;
  site: ProductShot;
  lead: { chip: string; text: string; count: string };
  cards: PlatformCard[];
}

/** One branch of the scale story's sample organisation, with its three figures (sample data). */
export interface PlatformBranch {
  _key?: string;
  name: string;
  /** The city ("Dubai"). */
  place: string;
  athletes: number;
  /** Attendance this term, a whole percent. */
  attendance: number;
  /** Collected this term, in integer minor units. */
  collected: PlatformAmount;
}

/**
 * One part of the scale story (ui.md 5g.2 "Scale story"), its name above it and, by `kind`: the
 * organisation above its branches with the roll-up, a prepared line of the Assistant, the rail of live
 * integrations, or the trust trio of linked cards.
 */
export type PlatformLayer = { _key?: string; label: string } & (
  | {
      kind: "tree";
      /** The picture's accessible name and caption (the sample note). */
      treeLabel: string;
      /** The organisation ("Elite Sports Academy") and its note ("UAE · 3 branches"). */
      root: string;
      rootNote?: string;
      /** The branch names alone: drawn as chips when `branches` is not given. */
      leaves: string[];
      /** The branches with their figures: the organisation picture with the roll-up. */
      branches?: PlatformBranch[];
      /** The three figures' names ("Athletes", "Attendance", "Collected"). */
      figureLabels?: { athletes: string; attendance: string; collected: string };
      /** The roll-up's name ("All branches"). */
      allLabel?: string;
      chip?: PlatformChip;
      body: string;
      links: (LinkRef & { _key?: string })[];
    }
  | {
      kind: "ai";
      text: string;
      pill: PlatformPill;
      body: string;
      link: LinkRef;
      /** The label every AI output carries ("AI-generated"). */
      aiLabel?: string;
    }
  | {
      kind: "providers";
      providers: { _key?: string; name: string; chip?: PlatformChip }[];
      link: LinkRef;
      /** Under the rail ("Works with, not endorsed by"). */
      note?: string;
    }
  | { kind: "links"; cards: PlatformCard[] }
);

/** `platformStack` — a group of capabilities as the scale story, one part under the other. */
export interface PlatformStackSection extends SectionBase {
  _type: "platformStack";
  title: string;
  layers: PlatformLayer[];
}

/** `platformIndex` — every capability as link rows in ruled columns, one per area, with a filter. */
export interface PlatformIndexSection extends SectionBase {
  _type: "platformIndex";
  title: string;
  /** The filter's accessible name and its first choice ("Filter by area", "All"). */
  filterLabel: string;
  allLabel: string;
  groups: {
    _key?: string;
    /** A stable id for the filter ("money"). */
    key: string;
    title: string;
    items: { _key?: string; title: string; href: string; chip?: PlatformChip }[];
  }[];
}

export type LandPlatformSection =
  | PlatformHeroSection
  | PlatformSaysSection
  | PlatformGroupSection
  | PlatformChecklistSection
  | PlatformIntroHeroSection
  | PlatformPictureSection
  | PlatformNumbersSection
  | PlatformDaySection
  | PlatformBentoSection
  | PlatformStorySection
  | PlatformCoachingSection
  | PlatformDuoSection
  | PlatformStackSection
  | PlatformIndexSection;
