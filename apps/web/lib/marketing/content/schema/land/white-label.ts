/**
 * New section types of the "white-label" area of the 2026-11 redesign (`/white-label`). Each is
 * `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/white-label.ts` and drawn by
 * `apps/web/components/land/sections/white-label/`.
 *
 * The page draws a fictional academy's website, email, invoice and app in the academy's colour
 * (`WlMock`): the words are content, the colours are tokens (`--programme-*` stand in for the
 * academy's own colour). Prices and plan names come from the price book, never typed.
 */
import type { IconKey } from "../icons";
import type { ShipStatus } from "../land";
import type { LinkRef, SectionBase } from "../core";

/** The academy colours the page offers: the brand's programme colour families (tokens). */
export type WlColour = "team" | "aquatic" | "individual" | "academic" | "combat" | "elite";

/** One programme card on the fictional academy's site. */
export interface WlProgramme {
  sport: string;
  title: string;
  /** Ages and days, e.g. "Ages 8 to 10 · Mon and Wed". */
  meta: string;
  /** The academy's own fee as it shows it, e.g. "AED 450". */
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

/** An email to a family, before and after the academy's own sender. */
export interface WlMockEmail {
  /** "Elite Sports Academy via Academorix". */
  sharedFrom: string;
  /** `notifications@academorix.com`. */
  sharedAddress: string;
  /** "Elite Sports Academy". */
  from: string;
  /** `news@mail.elitesports.example`. */
  address: string;
  subject: string;
  body: string;
  action: string;
  /** Footer on the academy's own sender: "Elite Sports Academy · Downtown Sports Park". */
  footer: string;
}

/** An invoice PDF, before and after white label. */
export interface WlMockInvoice {
  title: string;
  number: string;
  due: string;
  lines: { label: string; amount: string }[];
  totalLabel: string;
  total: string;
  /** Footer on the academy's own brand: "Elite Sports Academy · TRN on file". */
  footer: string;
}

/** The family app: the shared app's "find your academy" step, then the academy's own home. */
export interface WlMockApp {
  findTitle: string;
  findBody: string;
  fieldLabel: string;
  /** What the family typed, e.g. `elite.academorix.com`. */
  fieldValue: string;
  findAction: string;
  /** "Downtown Sports Park" under the academy's name. */
  place: string;
  greeting: string;
  nextLabel: string;
  session: string;
  where: string;
  going: string;
  payLabel: string;
  bill: string;
  amount: string;
  billNote: string;
  payAction: string;
}

/** The fictional academy every picture on the page shows. Each section carries what it draws. */
export interface WlMock {
  site?: WlMockSite;
  email?: WlMockEmail;
  invoice?: WlMockInvoice;
  app?: WlMockApp;
}

/** Words of a pause control on a loop longer than five seconds. */
export interface WlPause {
  /** Accessible name of the control, e.g. "Pause the brand switch". */
  label: string;
  pause: string;
  play: string;
}

export type WlSurface = "website" | "app" | "email" | "invoice";

/**
 * `wlHero` — the page's hero: the promise, a way to try a colour, the state of each part, and the
 * brand switch: the website, the app, an email and an invoice turning from the standard look into
 * the academy's own, one after another.
 */
export interface WlHeroSection extends SectionBase {
  _type: "wlHero";
  title: string;
  body: string;
  /** "Try your colour" (to the colour section on the page). */
  action: LinkRef;
  /** "See the prices" (a quiet link). */
  link?: LinkRef;
  /** Status of the parts not on sale yet ("coming"). */
  status?: ShipStatus;
  /** One line beside the status chip. */
  statusNote?: string;
  /** Accessible name of the step chips, e.g. "Where the brand changes, in order". */
  stepsLabel: string;
  steps: { key: WlSurface; label: string; alt: string }[];
  pause: WlPause;
  mock: WlMock;
}

/** `wlLooks` — the three looks of the academy website in the academy's colour. */
export interface WlLooksSection extends SectionBase {
  _type: "wlLooks";
  title: string;
  checks?: string[];
  /** Accessible name of the look buttons, e.g. "Look". */
  looksLabel: string;
  looks: { key: "bold" | "clean" | "night"; label: string; note: string }[];
  pause: WlPause;
  /** What the browser shows, for people who cannot see it. */
  alt: string;
  mock: WlMock;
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

/** `wlSurfaces` — the brand in the browser, the app, the inbox and on invoices. */
export interface WlSurfacesSection extends SectionBase {
  _type: "wlSurfaces";
  title: string;
  tiles: { key: WlSurface; caption: string; alt: string }[];
  mock: WlMock;
}

/** One brand app (add-on) as a card: what it does, its state, and its terms from the price book. */
export interface WlAppItem {
  /** Price book id (`own_domain`, `white_label`, `email_sender`, `branded_app`). */
  key: string;
  icon: IconKey;
  status?: ShipStatus;
  /** Words of the green chip on a part that works today ("Available"). */
  available?: string;
  title: string;
  body: string;
  /** The first, larger line of its terms (a price once on sale, else "Coming soon"). */
  lead: string;
  /** Further lines: where it is included, the plan it needs. */
  facts: string[];
}

/** `wlApps` — the brand apps with their terms, then the same by plan in a table. */
export interface WlAppsSection extends SectionBase {
  _type: "wlApps";
  title: string;
  items: WlAppItem[];
  table: {
    caption: string;
    /** The corner cell, e.g. "By plan". */
    corner: string;
    /** Plan names, from the price book. */
    columns: string[];
    rows: { feature: string; cells: { text: string; muted?: boolean }[] }[];
  };
  note?: string;
  link?: LinkRef;
}

export type LandWhiteLabelSection =
  | WlHeroSection
  | WlLooksSection
  | WlTrySection
  | WlSurfacesSection
  | WlAppsSection;
