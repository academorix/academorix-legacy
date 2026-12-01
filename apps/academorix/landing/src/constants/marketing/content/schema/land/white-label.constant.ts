/**
 * New section types of the "white-label" area of the 2026-11 redesign (`/white-label`). Each is
 * `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/white-label.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/white-label/`.
 *
 * Product screens are captured from the board (`ProductShot`, drawn live by the kit's `<Shot>`); the
 * colour preview draws a fictional academy's website (`WlMock`): the words are content, the colours
 * are tokens (`--programme-*` stand in for the academy's own colour). Prices and plan names come
 * from the price book, never typed.
 */
import type { ProductShot, ShipStatus } from "../land.constant";
import type { LinkRef, SectionBase } from "../core.constant";

/** The academy colours the page offers: the brand's programme colour families (tokens). */
export type WlColour = "team" | "aquatic" | "individual" | "academic" | "combat" | "elite";

/** One programme card on the fictional academy's site. */
export interface WlProgramme {
  sport: string;
  title: string;
  /** Ages and days, e.g. "Ages 8 to 10 · Mon and Wed". */
  meta: string;
  /** The academy's own fee as it shows it, e.g. "AED 450.00". */
  price: string;
  /** "a month". */
  per: string;
  /** "Book a trial". */
  link: string;
}

/** The fictional academy's public website (one page: header, hero band, programme cards). */
export interface WlMockSite {
  name: string;
  /** The letter on the crest. */
  initial: string;
  /** Address on the shared Academorix host, e.g. `elitesports.academorix.site`. */
  sharedUrl: string;
  /** Address on the academy's own domain, e.g. `join.elitesports.example`. */
  url: string;
  nav: string[];
  /** "Book a free trial". */
  action: string;
  /** "See the timetable". */
  secondary: string;
  /** "Football · Swimming · Tennis · Karate". */
  sports: string;
  title: string;
  body: string;
  programmes: WlProgramme[];
  /** "Prices include VAT." */
  priceNote: string;
  /** The footer line on the academy's own brand. */
  footer: string;
  /** The footer line on the standard look: "Powered by Academorix". */
  powered: string;
}

/** The fictional academy the colour preview shows. */
export interface WlMock {
  site?: WlMockSite;
}

/**
 * `wlHero` — the page's hero (board LandWhiteLabelP1): the promise, the prices button and a quiet
 * link, the state of the parts still to come, then one family app in three academies' brands
 * (three windows cut by the section's bottom edge) with one caption.
 */
export interface WlHeroSection extends SectionBase {
  _type: "wlHero";
  title: string;
  body: string;
  /** "See the prices" (the outline button). */
  action: LinkRef;
  /** "Compare plans" (a quiet link). */
  link?: LinkRef;
  /** Status of the parts not on sale yet ("coming"). */
  status?: ShipStatus;
  /** One line beside the status chip. */
  statusNote?: string;
  /** The same family app in three academies' brands (window frames, captured from the board). */
  shots: ProductShot[];
  /** One line under the three windows. */
  caption?: string;
}

/** One place families meet the brand: words and points beside one screen. */
export interface WlPlaceRow {
  /** Anchor of the row (a product bar topic, e.g. `own-email-sender`). */
  anchor?: string;
  eyebrow: string;
  title: string;
  body: string;
  checks?: string[];
  /** A chip under the points ("coming"). */
  status?: ShipStatus;
  shot: ProductShot;
  /** A small card under the points (the branded store app, still to come). */
  card?: { title: string; status?: ShipStatus; body: string };
  /** The one element lifted in front of a cropped phone: the academy that was found. */
  lift?: { name: string; initial: string; note: string; alt: string };
}

/** `wlPlaces` — the browser, the inbox and the phone: one row each, the screen on alternating sides. */
export interface WlPlacesSection extends SectionBase {
  _type: "wlPlaces";
  title: string;
  rows: WlPlaceRow[];
}

/** `wlKit` — the brand kit: the head on the start side, its points on the end side. */
export interface WlKitSection extends SectionBase {
  _type: "wlKit";
  title: string;
  items: string[];
}

/** `wlRemove` — what white label takes away: words and price beside a table, place by place. */
export interface WlRemoveSection extends SectionBase {
  _type: "wlRemove";
  title: string;
  status?: ShipStatus;
  /** The price line, from the price book. */
  price?: string;
  table: {
    caption: string;
    /** The first column's heading ("Where"). */
    corner: string;
    /** "Every plan". */
    every: string;
    /** "With white label". */
    with: string;
    /** What each place shows on every plan ("Powered by Academorix"). */
    everyCell: string;
    /** What each place shows with white label ("Your name only"). */
    withCell: string;
    /** The places. */
    rows: string[];
  };
}

/** How a brand add-on stands on one plan: included or free (a tick), not sold (a dash), a price. */
export interface WlCell {
  text: string;
  kind?: "yes" | "no" | "price";
}

/** `wlApps` — the brand add-ons by plan, prices from the price book. */
export interface WlAppsSection extends SectionBase {
  _type: "wlApps";
  title: string;
  table: {
    caption: string;
    /** Plan names, from the price book. */
    columns: string[];
    rows: { feature: string; status?: ShipStatus; cells: WlCell[] }[];
  };
  note?: string;
  /** "See every add-on", at the end of the head. */
  link?: LinkRef;
}

/** `wlNext` — the previous / next cards of the page's sibling group, above the closing band. */
export interface WlNextSection extends SectionBase {
  _type: "wlNext";
}

/** `wlTry` — pick a colour and see the site take it on, with the contrast check as you go. */
export interface WlTrySection extends SectionBase {
  _type: "wlTry";
  title: string;
  /** "Your colour". */
  legend: string;
  colours: { key: WlColour; label: string }[];
  /** The colour picked when the page opens. */
  initial: WlColour;
  check: {
    /** "Contrast check" (the colour's name follows). */
    title: string;
    white: string;
    dark: string;
    pass: string;
    fail: string;
    /** "We put dark text on your colour, …" with `usesDarkMark` in bold. */
    usesDark: string;
    usesDarkMark: string;
    usesWhite: string;
    usesWhiteMark: string;
    /** Shown while the ratios are measured. */
    measuring: string;
    /** The type sample on each colour chip, e.g. "Aa". */
    sample: string;
  };
  note?: string;
  caption?: string;
  alt: string;
  mock: WlMock;
}

export type LandWhiteLabelSection =
  | WlHeroSection
  | WlPlacesSection
  | WlKitSection
  | WlRemoveSection
  | WlTrySection
  | WlAppsSection
  | WlNextSection;
