/**
 * New section types of the "tours-run" area of the 2026-11 redesign: what five capability pages
 * draw that the capability template (`schema/land/modules.ts`) cannot express. The pages are
 * `/product/payments`, `/product/finance`, `/product/coaching`, `/product/app` and
 * `/product/messaging` (boards canvas-v21-4 LandModule{Payments,Finance,Coaching,App,Messaging}),
 * built with the template's types first. Each type is `{ _type, _key, ...fields }` extending
 * `SectionBase` (`anchor` is the product bar's topic id and is drawn as the section's id); mirrored
 * in `apps/academorix/cms/src/constants/schema-types/sections/land/tours-run.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/tours-run/`.
 *
 * - `runHero`  the template's `moduleHero` with what these boards add: the product's "by
 *              Academorix" lockup in place of the label (`lockup`, Pay), and under the actions a row
 *              of chips naming what the page covers (`chips`), or the store tiles (`stores`). The
 *              shorter lead a phone board drew (`phoneBody`) is not drawn (ACA-2291).
 * - `runSplit` the template's `moduleSplit` with a chip under the label (`status`), a titled
 *              problem box (`quoteTitle`), a fine note with its own chip under the points
 *              (`note`, `noteStatus`) and, in place of a screen, a tray of rules drawn as live rows
 *              (`rows`).
 * - `runFees`  the card fee by plan: label, title and lede beside it, then one tile per plan. The
 *              figures are written in the document from the price book (`payFeeBps`).
 * - `runList`  label, title and lede, then full-width rows under hairlines, each a tick (or a clock
 *              with the Coming chip); optional store tiles between the head and the rows.
 * - `runClosing` the template's `moduleClosing` whose actions keep their own `variant`, so a page
 *              whose one lime action is not "Book a demo" (the app: "Download the app", PAGE-TYPES
 *              section 10) steps the closing band's demo down to a secondary button.
 */
import type { SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { ShipStatus } from "../land.constant";
import type {
  ModuleClosingSection,
  ModuleHeroSection,
  ModuleSplitSection,
} from "./modules.constant";

/** A product of the "by Academorix" family with its own lockup (brand-family, owner 15 Nov). */
export type RunLockup = "pay";

/** A store the app is listed on: "iPhone" + "App Store", with a link once it is live. */
export interface RunStore {
  /** The small word on the tile: "iPhone", "Android". */
  platform: string;
  /** The store's name: "App Store", "Google Play". */
  store: string;
  /** Where the tile goes (the listing, else the download page). No link: a tile only. */
  href?: string;
  /** The tile's chip ("Coming"). */
  status?: ShipStatus;
  /** Accessible name of the link, e.g. "Get the app on the App Store". */
  label?: string;
}

export interface RunHeroSection extends Omit<ModuleHeroSection, "_type"> {
  _type: "runHero";
  /** The product's "by Academorix" lockup, drawn above the title in place of the label. */
  lockup?: RunLockup;
  /** The lockup's accessible name: "Pay by Academorix". */
  lockupLabel?: string;
  /** Small chips under the actions naming what the page covers. */
  chips?: string[];
  /** Store tiles under the actions. */
  stores?: RunStore[];
  /** The shorter lead a phone board drew; not drawn: phones show the whole lead (ACA-2291). */
  phoneBody?: string;
}

export interface RunSplitSection extends Omit<ModuleSplitSection, "_type"> {
  _type: "runSplit";
  /** A chip under the label ("Coming"). */
  status?: ShipStatus;
  /** The bold first words of the problem box ("The pain.", or a heading line). */
  quoteTitle?: string;
  /** A fine line under the points, with its own chip. */
  note?: string;
  noteStatus?: ShipStatus;
  /** Rules drawn as live rows in a tray, in place of a screen. */
  rows?: RunRow[];
}

/** A live row in a split's tray: a tick (or another icon, a staff photo, drawn avatars), words, a chip. */
export interface RunRow {
  title: string;
  body?: string;
  /** The row's icon; a tick when nothing else leads the row. */
  icon?: IconKey;
  /** A staff member's official photo (library id, e.g. "img-038") and the name it is read as. */
  photo?: string;
  photoName?: string;
  /** Drawn avatars of the families or athletes in the row: names of `public/shots/tours-run/avatars/<name>.svg`. */
  avatars?: string[];
  /** A chip at the row's end. */
  status?: ShipStatus;
  /** A neutral tag at the row's end ("Members only"). */
  tag?: string;
}

export interface RunFeesSection extends SectionBase {
  _type: "runFees";
  /** One tile per plan: "Starter", "1.5%", "of each family card payment". */
  items: { label: string; value: string; body: string }[];
}

export interface RunListSection extends SectionBase {
  _type: "runList";
  /** Store tiles between the head and the rows. */
  stores?: RunStore[];
  items: { text: string; status?: ShipStatus }[];
}

/** `moduleClosing` with the actions' own variants (`primary` lime, `secondary` outline). */
export interface RunClosingSection extends Omit<ModuleClosingSection, "_type"> {
  _type: "runClosing";
}

export type LandToursRunSection =
  | RunHeroSection
  | RunSplitSection
  | RunFeesSection
  | RunListSection
  | RunClosingSection;
