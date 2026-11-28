/**
 * New section types of the "modules" area of the 2026-11 redesign: the capability page template
 * (board LandModuleTemplate, section patterns on LandSectionCraft, pages redrawn on canvas-v21-3).
 * Mirror: apps/studio/schemaTypes/sections/land/modules.ts. Components:
 * apps/web/components/land/sections/modules/. Every type extends `SectionBase` (eyebrow, title,
 * titleMark, lede, anchor, tone): `eyebrow` is the small slashed label over a title, `anchor` is the
 * product bar's topic id (kit/pages.json) and is drawn as the section's id.
 *
 * The types, top to bottom of a capability page:
 *
 * - `moduleHero`      the page's own hero: label, h1 (`markStyle` ink or slab), lead, actions, a fine
 *                     note, and the hero scene `shot` (+ `phoneShot`, the phone composition) that
 *                     bleeds off the bottom of the hero (`layout: "center"`) or sits beside the
 *                     words (`layout: "split"`).
 * - `moduleOverview`  two or three framed screens with a caption under each (`figures`; layout
 *                     `three`, `two` (7 to 5) or `wideTwo` (one wide, then two)); the head puts the
 *                     title on the start side and the lede on the far side (`headLayout: "split"`)
 *                     or stacks them; optional `link`, `status` + `statusNote` after the lede, a
 *                     `footnote` under the figures. A figure may carry its own `anchor`.
 * - `moduleCards`     three cards, each a title and a list of points (`ModuleCheck`: words, a
 *                     Coming chip, a plan chip, provider tiles); `headLayout: "duo"` puts the head
 *                     at the start and the cards stacked beside it (5 to 7).
 * - `moduleSplit`     words beside a scene that bleeds off the band's far edge (`scene: "bleed"`)
 *                     or sits in a tray (`scene: "tray"`): a problem line (`quote`, `quoteStyle`
 *                     pain or quote), body, points with an icon, checks, a link, or a `card`
 *                     (pictogram, title, status, body, link) instead of a scene. `flip` puts the scene first.
 * - `moduleSays`      three statements under hairlines (a big display title and a line each), with
 *                     a sample-data note above.
 * - `modulePlans`     plan cards (words written from the price book) and an `extra` add-on row.
 * - `moduleChecklist` the feature checklist: one card per group (an optional `icon` in its tile, the
 *                     group's title and note, its points); `marker` slash or check, and a Coming
 *                     point shows a dashed mark and its chip. `layout` is no longer read.
 * - `moduleCase`      a sample case: a card with the story (kicker, title, body, steps with an
 *                     optional time) beside a screen, and a sample-data footnote.
 * - `moduleFaq`       questions beside their head (native disclosure, no script).
 * - `moduleRelated`   a row of link cards to related pages (on the kit's sideways row when it has
 *                     `previousLabel` and `nextLabel`).
 * - `moduleSiblings`  previous / next cards for the sibling pages, with the group's "see all" link.
 * - `moduleClosing`   the light closing band: label, title, lead, the one lime action, a second
 *                     action and the fine print (`primary.variant` / `secondary.variant`: the
 *                     primary is lime unless it says otherwise, the second is the outline button;
 *                     "tertiary" is the quiet one).
 *
 * Phone words on the body types (`phoneTitle`, `phoneLede`, `phoneBody` on a split) and a figure's
 * `phoneHide` are kept for the studio but not drawn: a phone shows every word and figure desktop
 * shows (ACA-2291, the owner: "some information is missing from the mobile design").
 *
 * Display fields on the body types: `look` (`standard` or
 * `bold`, see `ModuleLook`; use the look the page's board draws, the same on every body section).
 *
 * Prices, allowances and counts in any of these words are written in the document from the price
 * book (`@academorix/domain`), never typed.
 */
import type { IconKey } from "../icons";
import type { ProductShot, ShipStatus } from "../land";
import type { PictogramName } from "@academorix/brand/pictograms";
import type { Cta, LinkRef, SectionBase } from "../core";
import type { PlayerCardData, PlayerCardLabels } from "./home";

/** How the marked words of a title are painted: mark-coloured letters, or the lime slab. */
export type ModuleMarkStyle = "ink" | "slab";

/**
 * How the board draws the template: `standard` (Schedule, Front desk: titles at the h2 size, a 7 to
 * 5 head) or `bold` (Enrolment, Staff: 52 px titles, a head in halves with the lede kept to 52ch,
 * 18 px captions, a 260 px checklist title column, a display case title, hairlines between bands).
 */
export type ModuleLook = "standard" | "bold";

/** One point in a card or checklist. */
export interface ModuleCheck {
  text: string;
  /** Draws the Coming chip after the words. */
  status?: "coming";
  /** A plan chip after the words, e.g. "Pro and up". */
  plan?: string;
  /** Providers named on the point, drawn as "works with" tiles (names as the product code lists them). */
  logos?: string[];
}

/**
 * The console's kanban, drawn in HTML (components/land/kit/kanban.tsx): ONE pattern for every board
 * on the site (design lane boards ViewsRule, EnrolmentViews, TasksViews, IssuesViews). A column has
 * a head with the status word and its count, a 3 px status bar and cards; a card has the name, a
 * line of meta, the owner's photo or initials, a date and one status chip. Cards that moved
 * carry `moveFrom`: they glide from that column when the board comes into view, once.
 */
export type KanbanTone = "neutral" | "warn" | "info" | "accent" | "ok" | "bad";

/** A chip is always an icon and words; the tone is never the only signal. */
export interface KanbanChip {
  label: string;
  tone: KanbanTone;
}

export interface KanbanCard {
  /** The person or thing the card is about (one line, an ellipsis after two). */
  title: string;
  /** Age, team, sport: a muted line under the title. */
  meta?: string;
  /** Who owns it, as their name (the card draws the initials). Empty: unassigned (a dashed ring). */
  owner?: string;
  /** The date or time, a short word. */
  date?: string;
  chip?: KanbanChip;
  /** This card arrived from the column at this index (zero based): it glides from there once. */
  moveFrom?: number;
}

export interface KanbanColumn {
  /** The status word. */
  title: string;
  /** A muted line under the title (the trial board's "Coming tomorrow"). */
  note?: string;
  tone: KanbanTone;
  /** The column's real count (more than the cards shown when `more` is set). */
  count: number;
  cards: KanbanCard[];
  /** The foot line when the column holds more than it shows ("Add enquiry", "Enrolled this term: 7"). */
  more?: string;
}

/** A session header above the columns (the trial card: team, time, places left, the coach). */
export interface KanbanSession {
  team: string;
  detail?: string;
  when: string;
  chip?: KanbanChip;
  place?: string;
  placesLabel: string;
  placesValue: string;
  /** 0 to 100: how full the session is. */
  fill: number;
  fillLabel: string;
  placesNote?: string;
  coach: string;
  coachNote?: string;
}

export interface KanbanBoard {
  /** What the board shows, for assistive technology. */
  label: string;
  /** A page head over the columns (the hero's "Enrolment"); the trial board has a `session` instead. */
  heading?: string;
  subheading?: string;
  session?: KanbanSession;
  columns: KanbanColumn[];
}

/** A framed screen with its caption. */
export interface ModuleFigure {
  /** In-page anchor of this figure (a product bar topic that lands on one figure). */
  anchor?: string;
  title?: string;
  body?: string;
  status?: ShipStatus;
  /**
   * The chip's own words, in place of the site's word for the status ("In the family app: Coming").
   * Leave empty to use the site's word.
   */
  statusLabel?: string;
  /** A plan chip beside the title, e.g. "Pro and up". */
  plan?: string;
  shot: ProductShot;
  /**
   * The screen drawn as the console's kanban (kit/kanban.tsx) instead of `shot`: the pattern,
   * with the cards that moved gliding from their old column once. `shot` stays as the fallback.
   */
  board?: KanbanBoard;
  /**
   * The phone board's own crop of this screen (below 768 px). Leave empty where the desktop
   * picture is already about phone width.
   */
  phoneShot?: ProductShot;
  /** Not read: every figure shows on phones too (ACA-2291). */
  phoneHide?: boolean;
}

/** Shorter words a phone board drew for the title and the lede; not drawn (ACA-2291). */
export interface ModulePhoneWords {
  phoneTitle?: string;
  phoneLede?: string;
}

export interface ModuleHeroSection extends SectionBase {
  _type: "moduleHero";
  title: string;
  /** Words after the label, behind a dot (e.g. "Pro and Business"). */
  eyebrowNote?: string;
  markStyle?: ModuleMarkStyle;
  body: string;
  ctas?: Cta[];
  /** A fine line under the actions. */
  note?: string;
  layout?: "center" | "split";
  shot: ProductShot;
  /** The scene drawn as the console's kanban instead of `shot` (the phone keeps `phoneShot`). */
  board?: KanbanBoard;
  /**
   * How much of the scene shows before the hero ends, in board pixels at 1200 wide (the board cuts
   * the scene with the hero's bottom edge). Unset: the whole scene.
   */
  sceneHeight?: number;
  /** The phone composition of the scene (shown below 768 px). */
  phoneShot?: ProductShot;
  /** The app's holo player cards drawn as the scene, in place of `shot` and `phoneShot`. */
  holoCards?: ModuleHoloCards;
  /**
   * The scene runs to the window's edges (the board's `lm-bleed`): the shot is the whole 1440 px
   * window width, drawn 1 to 1 up to 1440 px and centred beyond, and the hero cuts it at the
   * bottom. Unset: the scene sits in the page column. The phone composition always sits in the
   * column.
   */
  bleed?: boolean;
}

/**
 * The app's own holo player cards as a scene (owner, 28 Nov, round 2; ui.md 5g.11 "Holo player
 * cards"): HeroUI Pro `HoloCard` dressed by the brand, the card the console draws, never a flat
 * captured card. Each card's sport, layout, tier and stat names come from the sport registry.
 */
export interface ModuleHoloCards {
  cards: PlayerCardData[];
  /** The words every player card shares (the screen-reader sentence, the chips). */
  labels: PlayerCardLabels;
}

/** The shape of a section's head: title and lede side by side, stacked at the start, or centred. */
export type ModuleHeadLayout = "split" | "stack" | "center";

/** Cards also take `duo`: the head (label, title, lede) at the start, the cards stacked beside it. */
export type ModuleCardsHeadLayout = ModuleHeadLayout | "duo";

export interface ModuleOverviewSection extends SectionBase, ModulePhoneWords {
  _type: "moduleOverview";
  headLayout?: ModuleHeadLayout;
  layout?: "three" | "two" | "wideTwo";
  /** The screens sit on one white (surface) panel with its shadow on the page ground (owner, 16 Nov, E3). */
  panel?: boolean;
  link?: LinkRef;
  /** A chip after the lede, with `statusNote` beside it. */
  status?: ShipStatus;
  statusNote?: string;
  figures: ModuleFigure[];
  footnote?: string;
  /** No longer drawn (PAGE-TYPES 17 and 20: no rule lines down a page); kept so old documents still load. */
  guides?: boolean;
  look?: ModuleLook;
}

export interface ModuleCardsSection extends SectionBase, ModulePhoneWords {
  _type: "moduleCards";
  headLayout?: ModuleCardsHeadLayout;
  cards: { title: string; items: ModuleCheck[] }[];
  /** No longer drawn (PAGE-TYPES 17 and 20: no rule lines down a page); kept so old documents still load. */
  guides?: boolean;
  look?: ModuleLook;
}

export interface ModuleSplitSection extends SectionBase, ModulePhoneWords {
  _type: "moduleSplit";
  quote?: string;
  quoteStyle?: "pain" | "quote";
  body?: string;
  /** The shorter body a phone board drew; not drawn (ACA-2291). */
  phoneBody?: string;
  points?: { icon?: IconKey; title: string; body: string }[];
  checks?: string[];
  /** Groups of points under a small uppercase title each (the kiosk's "At the door", "Locked down"). */
  groups?: { title: string; items: ModuleCheck[] }[];
  link?: LinkRef;
  /**
   * `bleed`: the scene runs off the band's far edge. `tray`: in a tray. `plain`: bare in its
   * column, no tray and no bleed (lifted cards whose own shadows are the frame). `tablet`: the
   * `shot` (frame `tablet`) in the kit's tablet frame, centred in its column.
   */
  scene?: "bleed" | "tray" | "plain" | "tablet";
  /** A tray scene narrower than its column: its width on the board (px), set at the far edge. */
  sceneWidth?: number;
  shot?: ProductShot;
  phoneShot?: ProductShot;
  /** The app's holo player cards drawn as the scene, in place of `shot` and `phoneShot`. */
  holoCards?: ModuleHoloCards;
  card?: {
    pictogram?: PictogramName;
    icon?: IconKey;
    title: string;
    status?: ShipStatus;
    body: string;
    link?: LinkRef;
  };
  flip?: boolean;
  /** No longer drawn (PAGE-TYPES 17 and 20: no rule lines down a page); kept so old documents still load. */
  guides?: boolean;
  look?: ModuleLook;
}

export interface ModuleSaysSection extends SectionBase {
  _type: "moduleSays";
  note?: string;
  items: { title: string; body: string }[];
}

export interface ModulePlansSection extends SectionBase {
  _type: "modulePlans";
  plans: {
    name: string;
    /** "2 branches". */
    count: string;
    body: string;
    /** "AED 449.00 a month · no VAT", written from the price book. */
    price: string;
    highlight?: boolean;
  }[];
  extra?: {
    title: string;
    status?: ShipStatus;
    body: string;
    link?: LinkRef;
    shot?: ProductShot;
  };
}

export interface ModuleChecklistSection extends SectionBase, ModulePhoneWords {
  _type: "moduleChecklist";
  /**
   * Kept so documents written for the old table still load: every checklist is now drawn as one
   * card per group (ACA-2299), whatever the layout says.
   */
  layout?: "columns" | "rows";
  marker?: "slash" | "check";
  /**
   * One card per group: the icon in its tile (optional; without one the card shows its number),
   * the group's name, its one-line note and its points.
   */
  groups: { title: string; note?: string; icon?: IconKey; items: ModuleCheck[] }[];
  /** No longer drawn (PAGE-TYPES 17 and 20: no rule lines down a page); kept so old documents still load. */
  guides?: boolean;
  look?: ModuleLook;
}

export interface ModuleCaseSection extends SectionBase, ModulePhoneWords {
  _type: "moduleCase";
  /** Words after the label, behind a dot ("An invented academy, sample data"). */
  eyebrowNote?: string;
  /** The chip on the card: "Sample". */
  sample: string;
  kicker: string;
  /** Words after the kicker, behind a dot. */
  kickerNote?: string;
  caseTitle: string;
  caseStyle?: "plain" | "display";
  body?: string;
  steps: { time?: string; lead: string; text: string }[];
  shot: ProductShot;
  /** The phone board's crop of the screen (below 768 px). */
  phoneShot?: ProductShot;
  footnote?: string;
  /** No longer drawn (PAGE-TYPES 17 and 20: no rule lines down a page); kept so old documents still load. */
  guides?: boolean;
  look?: ModuleLook;
}

export interface ModuleFaqSection extends SectionBase, ModulePhoneWords {
  _type: "moduleFaq";
  items: { q: string; a: string }[];
}

export interface ModuleRelatedSection extends SectionBase {
  _type: "moduleRelated";
  /** The link words on each card: "Open". */
  linkLabel: string;
  /**
   * The row's arrow words ("Previous pages", "Next pages"). With both, the cards sit on the kit's
   * sideways row (it scrolls where they do not fit); without, they stay a plain grid.
   */
  previousLabel?: string;
  nextLabel?: string;
  items: { title: string; body: string; href: string }[];
}

export interface ModuleSiblingsSection extends SectionBase {
  _type: "moduleSiblings";
  title: string;
  all: LinkRef;
  prevLabel: string;
  nextLabel: string;
  prev: { name: string; href: string; brief: string };
  next: { name: string; href: string; brief: string };
}

export interface ModuleClosingSection extends SectionBase {
  _type: "moduleClosing";
  title: string;
  primary: Cta;
  secondary?: Cta;
  fine?: string;
}

export type LandModulesSection =
  | ModuleHeroSection
  | ModuleOverviewSection
  | ModuleCardsSection
  | ModuleSplitSection
  | ModuleSaysSection
  | ModulePlansSection
  | ModuleChecklistSection
  | ModuleCaseSection
  | ModuleFaqSection
  | ModuleRelatedSection
  | ModuleSiblingsSection
  | ModuleClosingSection;
