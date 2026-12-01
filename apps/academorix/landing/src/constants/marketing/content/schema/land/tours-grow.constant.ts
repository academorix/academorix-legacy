/**
 * New section types of the "tours-grow" area of the 2026-11 redesign: the parts of six capability
 * pages (/product/websites, /product/marketing, /product/reports, /product/apps, /product/setup,
 * /product/shop; boards canvas-v21-4 LandModule<Name>P1..Pn) that the capability template's types
 * (`schema/land/modules.ts`) cannot draw. Everything else on those pages uses the template's types.
 * Each extends `SectionBase` (eyebrow = the slashed label, title + titleMark, lede, anchor, tone);
 * mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/tours-grow.constant.ts`, drawn by
 * `apps/academorix/landing/src/components/land/sections/tours-grow/`.
 *
 * - `growHero`      the page's own hero, words on the start side and the scene beside them: label
 *                   (+ note) or the product's "by Academorix" lockup (+ a chip), h1, lead, actions, a fine line (optionally behind a status chip),
 *                   "works with" tile rows, anchor chips, and an optional wide screen under the
 *                   words that the hero's bottom edge cuts (Apps); or, in place of the scene, the
 *                   reach stage (`reach`, Marketing, ACA-2940).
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
 * - `growPlans`     a plan-by-plan row (a cell per plan: a value, its unit, a quiet line) and notes
 *                   with an icon under it (Shop's "An add-on, priced plainly").
 * - `growNext`      the previous / next cards of the page's sibling group (from the product bar's
 *                   data, PAGE-TYPES section 3), placed above the closing band.
 * - `growCards`     cards: a screen on top (`shots`), a pictogram tile (`features`), a developer
 *                   box with code or checks (`dev`), or a hairline grid of points (`grid`).
 *
 * Prices, plan names and allowances in any of these words are written in the document from the
 * price book (`@academorix/domain`), never typed.
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { ProductShot, ShipStatus } from "../land.constant";
import type { ModuleFigure } from "./modules.constant";

/** How the marked words of a title are painted: mark-coloured letters, or the lime slab. */
export type GrowMarkStyle = "ink" | "slab";

/** A provider tile: its name, and whether the connection is still coming. */
export interface GrowTile {
  name: string;
  coming?: boolean;
}

/** A product of the "by Academorix" family whose lockup a hero may carry (brand-family README). */
export type GrowLockup = "sites" | "shop";

/**
 * A channel of the reach stage: the four a campaign really sends on today (`MARKETING_CHANNELS` in
 * `@academorix/domain`: email, push, in-app, text). Written out, never computed from a list.
 */
export type GrowReachKind = "email" | "push" | "inApp" | "sms";

/** How a check line of the reach stage's composer reads: done, left out, or the under-18 guard. */
export type GrowReachCheckKind = "ok" | "out" | "guard";

/** One check line of the composer ("Checked now, and again at send time"). */
export interface GrowReachCheck {
  kind: GrowReachCheckKind;
  text: string;
}

/** One row of the email tile's inbox. */
export interface GrowReachMail {
  from: string;
  time: string;
  subject: string;
  /** The new message: a dot and a tinted row. */
  unread?: boolean;
}

/** One row of a guardian's consent record: the channel, its name, the answer and its date. */
export interface GrowReachRecordRow {
  kind: GrowReachKind;
  label: string;
  /** The answer and its date ("Yes · 14 Nov"). */
  value: string;
  /** A yes (a check) or a no (a minus); the words say it too. */
  yes: boolean;
}

/**
 * The hero's reach stage (ACA-2940, "One yes, every channel"; boards LandHeroMktADark / Light /
 * Phone): one campaign in a composer, lines to the channels it is sent on and to what it brought
 * in, the consent record and the unsubscribe beside them, and the two "no" chips. Every word is
 * here; the drawing is the component's. Only channels Marketing sends today are drawn: a channel
 * that is Coming never gets a tile or a line here (it stays in the hero's "Coming" row).
 */
export interface GrowReach {
  /** The whole stage described for a screen reader (the stage is one picture). */
  label: string;
  academy: string;
  /** The short time on the channel tiles ("now"). */
  now: string;
  /** The composer's status chip ("Draft"). */
  draft: string;
  /** The campaign's title, also the push, in-app and website banner title. */
  campaign: string;
  when: string;
  /** How many said yes ("412") and what they are ("guardians said yes"). */
  yesCount: string;
  yesLabel: string;
  checks: GrowReachCheck[];
  /** The composer's own button, part of the frame ("Send for approval"). */
  approve: string;
  push: { label: string; clock: string; date: string; body: string };
  email: { label: string; folder: string; rows: GrowReachMail[] };
  sms: { label: string; body: string };
  inApp: { label: string; body: string; link: string };
  /** One guardian's record of yes and no, per channel. */
  record: { label: string; rows: GrowReachRecordRow[]; note: string };
  unsubscribe: { label: string; body: string; chip: string };
  site: { label: string; host: string; link: string };
  results: { label: string; count: string; countLabel: string; amount: string; note: string };
  /** The two "no" chips: the people left out, and the under-18 rule. */
  leftOut: string;
  child: string;
  /** The phone's label over the parts it shows as chips ("Also"). */
  more: string;
}

export interface GrowHeroSection extends SectionBase {
  _type: "growHero";
  title: string;
  /** The product's lockup in place of the label ("Sites by Academorix"). */
  lockup?: GrowLockup;
  /** The lockup's accessible name ("Sites by Academorix"). */
  lockupLabel?: string;
  /** A chip after the lockup ("Coming"). */
  lockupStatus?: ShipStatus;
  /** Words after the label, behind a dot ("One store, one bill"). */
  eyebrowNote?: string;
  markStyle?: GrowMarkStyle;
  body: string;
  ctas?: Cta[];
  /** A fine line under the actions. */
  note?: string;
  /** Strong words that open the fine line ("An add-on after launch."). */
  noteLead?: string;
  /** An icon before the fine line. */
  noteIcon?: IconKey;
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
  /**
   * The reach stage in place of the scene (ACA-2940): drawn from these words on the page, with the
   * phone's own composition; `shot` stays for the share picture and an older dataset.
   */
  reach?: GrowReach;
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
  /**
   * Sample figures shown as whole cards above the screen (invented data: label, the figure, a
   * quiet line). Optional: without it the card keeps the story beside the screen.
   */
  stats?: { label: string; value: string; note?: string }[];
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
  /**
   * `shots` only: the words of the sideways row (its accessible name and its arrows), as the
   * kit's `Rail` takes them.
   */
  rail?: { region: string; previous: string; next: string };
}

export interface GrowPlansSection extends SectionBase {
  _type: "growPlans";
  /** One cell per plan, in plan order. */
  plans: {
    name: string;
    /** The figure or word ("Included"), written from the price book. */
    value: string;
    /** Small words after the value ("a month"). */
    unit?: string;
    /** A quiet line under it ("Add-on", "No extra charge"). */
    sub?: string;
  }[];
  /** Notes in a row under the plans. */
  notes?: { icon?: IconKey; title: string; body: string }[];
}

export interface GrowNextSection extends SectionBase {
  _type: "growNext";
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
  | GrowCardsSection
  | GrowPlansSection
  | GrowNextSection;
