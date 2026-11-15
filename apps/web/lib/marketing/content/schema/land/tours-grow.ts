/**
 * New section types of the "tours-grow" area of the 2026-11 redesign: the parts of five capability
 * pages (/product/websites, /product/marketing, /product/reports, /product/apps, /product/setup;
 * boards canvas-v21-3 LandModule<Name>P1..Pn) that the capability template's types
 * (`schema/land/modules.ts`) cannot draw. Everything else on those pages uses the template's types.
 * Each extends `SectionBase` (eyebrow = the slashed label, title + titleMark, lede, anchor, tone);
 * mirrored in `apps/studio/schemaTypes/sections/land/tours-grow.ts`, drawn by
 * `apps/web/components/land/sections/tours-grow/`.
 *
 * - `growHero`      the page's own hero, words on the start side and the scene beside them: label
 *                   (+ note), h1, lead, actions, a fine line (optionally behind a status chip),
 *                   "works with" tile rows, anchor chips, and an optional wide screen under the
 *                   words that the hero's bottom edge cuts (Apps).
 * - `growSplit`     words beside a scene (bleeding off the band, or in a tray): the pain and what
 *                   Academorix provides as two labelled blocks, checks, file-type tiles, numbered
 *                   steps, links. `layout: "stack"` puts the words in a row and the scene under
 *                   them at full width.
 * - `growList`      words on the start side, a list of rows in a tray that bleeds off the far edge
 *                   (a thumbnail, a title, a line, a tag or a status chip).
 * - `growWorks`     a "works with" strip of provider tiles under a short head.
 * - `growCase`      a sample case: a card with the story (label, chip, title, body, term / text
 *                   rows) beside a screen.
 * - `growSteps`     numbered steps in a row under the head.
 * - `growPrices`    the add-on price book table (rows per group, a cell per plan, a status).
 * - `growProviders` rows of apps, each with the services it works with.
 * - `growCards`     cards: a screen on top (`shots`), a pictogram tile (`features`), a developer
 *                   box with code or checks (`dev`), or a hairline grid of points (`grid`).
 *
 * Prices, plan names and allowances in any of these words are written in the document from the
 * price book (`@academorix/domain`), never typed.
 */
import type { Cta, LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { ProductShot, ShipStatus } from "../land";
import type { ModuleFigure } from "./modules";

/** How the marked words of a title are painted: mark-coloured letters, or the lime slab. */
export type GrowMarkStyle = "ink" | "slab";

/** A provider tile: its name, and whether the connection is still coming. */
export interface GrowTile {
  name: string;
  coming?: boolean;
}

export interface GrowHeroSection extends SectionBase {
  _type: "growHero";
  title: string;
  /** Words after the label, behind a dot ("One store, one bill"). */
  eyebrowNote?: string;
  markStyle?: GrowMarkStyle;
  body: string;
  ctas?: Cta[];
  /** A fine line under the actions. */
  note?: string;
  /** A status chip before the fine line. */
  noteStatus?: ShipStatus;
  /** Rows of provider tiles under the actions ("Works with", "Coming"). */
  works?: { label: string; tiles: GrowTile[] }[];
  /** Small chips naming what the page covers, each a link to its part. */
  chips?: { label: string; href: string; icon?: IconKey }[];
  /** The scene beside the words. */
  shot: ProductShot;
  /** The phone composition of the scene (shown below 768 px). */
  phoneShot?: ProductShot;
  /** A wide screen under the words, cut by the hero's bottom edge. */
  wide?: ProductShot;
  wideStatus?: ShipStatus;
}

export interface GrowSplitSection extends SectionBase {
  _type: "growSplit";
  /** A chip under the title. */
  status?: ShipStatus;
  /** The problem: a labelled block ("The pain") or a titled note. */
  pain?: { label?: string; title?: string; text: string };
  /** What Academorix does about it, under its own label. */
  provides?: { label: string; text: string };
  body?: string;
  checks?: string[];
  /** File-type tiles under a small label ("Start from the files they all export"). */
  files?: { label: string; items: string[] };
  /** Numbered steps (in place of checks). */
  steps?: { title: string; body: string }[];
  links?: LinkRef[];
  /** `split` (default): words beside the scene; `stack`: words in a row, the scene under them. */
  layout?: "split" | "stack";
  scene?: "bleed" | "tray";
  shot: ProductShot;
  phoneShot?: ProductShot;
  /** Put the scene on the reading-start side. */
  flip?: boolean;
  /** `stack` only: framed screens with their captions in a row under the wide scene. */
  figures?: ModuleFigure[];
}

export interface GrowListRow {
  title: string;
  body?: string;
  /** A quiet tag on the far side ("Lead", "Embed"). */
  tag?: string;
  status?: ShipStatus;
  icon?: IconKey;
  /** A small preview on the start side (a template's look). */
  thumb?: ProductShot;
}

export interface GrowListSection extends SectionBase {
  _type: "growList";
  /** A chip after the label. */
  status?: ShipStatus;
  rows: GrowListRow[];
}

export interface GrowWorksSection extends SectionBase {
  _type: "growWorks";
  tiles: GrowTile[];
}

export interface GrowCaseSection extends SectionBase {
  _type: "growCase";
  /** Words after the label, behind a dot. */
  eyebrowNote?: string;
  /** The chip on the card ("Sample"); leave empty when the screen carries it. */
  sample?: string;
  /** A label inside the card ("Sample · Elite Sports Academy"). */
  cardLabel?: string;
  caseTitle: string;
  caseStyle?: "plain" | "display";
  body?: string;
  rows: { term: string; text: string }[];
  shot: ProductShot;
}

export interface GrowStepsSection extends SectionBase {
  _type: "growSteps";
  items: { title: string; body: string }[];
}

/** One plan's cell in the price table: the words, a quiet line, and how it reads. */
export interface GrowPriceCell {
  text: string;
  sub?: string;
  kind?: "included" | "not_sold" | "price";
}

export interface GrowPricesSection extends SectionBase {
  _type: "growPrices";
  /** The column heads: the add-on, each plan, the status. */
  columns: string[];
  groups: {
    title: string;
    rows: {
      name: string;
      note?: string;
      cells: GrowPriceCell[];
      status: { kind: "live" | "coming" | "beta"; label: string };
      statusNote?: string;
    }[];
  }[];
  notes?: string[];
}

export interface GrowProvidersSection extends SectionBase {
  _type: "growProviders";
  rows: {
    icon?: IconKey;
    title: string;
    body: string;
    providers: GrowTile[];
  }[];
  link?: LinkRef;
}

export interface GrowCard {
  title: string;
  body: string;
  icon?: IconKey;
  status?: ShipStatus;
  shot?: ProductShot;
  /** A code sample (a signed webhook delivery). */
  code?: string;
  /** What the code sample is, for people who cannot see it. */
  codeLabel?: string;
  checks?: string[];
}

export interface GrowCardsSection extends SectionBase {
  _type: "growCards";
  variant: "shots" | "features" | "dev" | "grid";
  items: GrowCard[];
}

export type LandToursGrowSection =
  | GrowHeroSection
  | GrowSplitSection
  | GrowListSection
  | GrowWorksSection
  | GrowCaseSection
  | GrowStepsSection
  | GrowPricesSection
  | GrowProvidersSection
  | GrowCardsSection;
