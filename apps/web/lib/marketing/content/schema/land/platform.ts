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
 */
import type { Cta, SectionBase } from "../core";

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
  groups: { _key?: string; title: string; items: string[] }[];
}

export type LandPlatformSection =
  | PlatformHeroSection
  | PlatformSaysSection
  | PlatformGroupSection
  | PlatformChecklistSection;
