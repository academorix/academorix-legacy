/**
 * Section types of four add-on pages that are about the academy's own name and address
 * (`/pricing/add-ons/own-domain`, `white-label`, `email-sender`, `whatsapp-number`; design source
 * `academorix-design-canvases/landing-addons-canvas`, boards `LandAddOn<Name>P1`, `P2`, phone parts).
 * Each is `{ _type, _key, ...fields }`; mirrored field for field in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/addons-brand.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/addons/{own-domain,white-label,email-sender,whatsapp-number}`.
 *
 * Every word a visitor reads in these drawings is a field here (the drawn academy is the invented
 * Elite Sports Academy): nothing is typed in a component. Prices are never here: the capsule and
 * the table come from the price book (`../../docs/land/addons-prices.constant.ts`).
 */
import type { SectionBase } from "../core.constant";
import type { AoHeroBase } from "./addons.constant";

/* ─── own-domain ──────────────────────────────────────────────────────────────────────────── */

/** `aoDomainHero`: the address bar at display size; one address is selected and retyped. */
export interface AoDomainHeroSection extends AoHeroBase {
  _type: "aoDomainHero";
  /** "Your address on Academorix is on every plan and is not replaced." */
  note: string;
  /** The address before, in three parts joined without a gap (a phone stacks the parts). */
  from: string[];
  /** The address after, in three parts. */
  to: string[];
  /** "Checking". */
  checking: string;
  /** "Verified". */
  verified: string;
  /** What the bar shows, for people who cannot see it. */
  alt: string;
}

/** `aoDomainThread`: the three set-up steps on a night stage, a rail that fills and a certificate. */
export interface AoDomainThreadSection extends SectionBase {
  _type: "aoDomainThread";
  label: string;
  title: string;
  /** "Step". */
  stepWord: string;
  /** "of 03". */
  of: string;
  /** The step names beside the counter. */
  names: string[];
  steps: { title: string; text: string }[];
  add: {
    address: string;
    /** "Console" and "Website": the two choices. */
    console: string;
    website: string;
    added: string;
    alt: string;
  };
  records: {
    items: { type: string; name: string; value: string }[];
    nameLabel: string;
    valueLabel: string;
    copy: string;
    notFound: string;
    found: string;
    alt: string;
  };
  check: {
    address: string;
    checking: string;
    verified: string;
    stages: string[];
    alt: string;
  };
  cert: { title: string; address: string; issued: string; renews: string; alt: string };
}

/** `aoDomainShows`: the lime stage, where the address shows (console, family sign-up, emails). */
export interface AoDomainShowsSection extends SectionBase {
  _type: "aoDomainShows";
  label: string;
  title: string;
  lead: string;
  /** The drawn academy ("Elite Sports Academy"). */
  academy: string;
  verified: string;
  console: {
    title: string;
    text: string;
    address: string;
    heading: string;
    rows: { time: string; name: string; tone: "ok" | "bad" | "warn" }[];
    alt: string;
  };
  signup: {
    title: string;
    text: string;
    address: string;
    heading: string;
    fields: string[];
    button: string;
    alt: string;
  };
  email: {
    title: string;
    text: string;
    address: string;
    from: string;
    subject: string;
    time: string;
    link: string;
    alt: string;
  };
  /** "While people sign in, the bar shows auth.academorix.com for a moment." */
  note: string;
}

/* ─── white-label ─────────────────────────────────────────────────────────────────────────── */

/** One invented academy the stage wears: its name, look in words and four swatches. */
export interface AoSkin {
  name: string;
  look: string;
  /** Four colour dots (the academy's own colours are content, not tokens). */
  swatches: string[];
}

/** `aoWhiteHero`: the stage that re-skins itself with a wipe along the brand lean. */
export interface AoWhiteHeroSection extends AoHeroBase {
  _type: "aoWhiteHero";
  /** The name on the stage while it is still Academorix. */
  ours: string;
  /** Elite Sports Academy, Coral Bay Swim School, Northfield Athletics (in this order). */
  academies: AoSkin[];
  signIn: { line: string; field: string; button: string };
  alt: string;
  tabsAlt: string;
}

/** The words of the five surfaces the wall re-skins. */
export interface AoWallSurfaces {
  school: string;
  /** The place under the name. */
  place: string;
  invoice: {
    caption: string;
    tag: string;
    title: string;
    due: string;
    meta: { label: string; value: string }[];
    lines: { label: string; value: string }[];
    total: { label: string; value: string };
    pay: string;
    options: string[];
    foot: string;
    alt: string;
  };
  signin: { caption: string; sub: string; field: string; button: string; alt: string };
  email: {
    caption: string;
    from: string;
    fromVia: string;
    subject: string;
    time: string;
    title: string;
    button: string;
    alt: string;
  };
  widget: {
    caption: string;
    title: string;
    days: string[];
    times: string[];
    alt: string;
  };
  cert: {
    caption: string;
    title: string;
    awarded: string;
    team: string;
    note: string;
    role: string;
    alt: string;
  };
}

/** `aoWhiteWall`: five surfaces start in Academorix's own look and re-skin one after another. */
export interface AoWhiteWallSection extends SectionBase {
  _type: "aoWhiteWall";
  label: string;
  title: string;
  lead: string;
  /** "Powered by Academorix". */
  poweredBy: string;
  surfaces: AoWallSurfaces;
  note: string;
}

/** `aoWhiteChanges`: what changes, and what never changes. */
export interface AoWhiteChangesSection extends SectionBase {
  _type: "aoWhiteChanges";
  changes: {
    label: string;
    title: string;
    /** The words of the title on the lime marker. */
    titleMark: string;
    items: { title: string; text: string }[];
    note: string;
  };
  stays: {
    title: string;
    /** The words of the title on the lime marker. */
    titleMark: string;
    items: { title: string; text: string }[];
    why: string;
    alt: string;
  };
}

/* ─── email-sender ────────────────────────────────────────────────────────────────────────── */

/** One mail in the inbox the hero draws. */
export interface AoMailRow {
  /** Not drawn: a person shows their cast character (`LandPerson`), never initials. Kept for stored content. */
  initials?: string;
  /**
   * The sender is not one person (an office, a school, a business): it shows letters from its name
   * (`initialsOf`). Otherwise the sender is a person and shows their cast character.
   */
  org?: boolean;
  who: string;
  subject: string;
  preview: string;
  time: string;
}

/** `aoEmailHero`: an inbox; the top email's sender flips to the academy's own address. */
export interface AoEmailHeroSection extends AoHeroBase {
  _type: "aoEmailHero";
  inbox: {
    search: string;
    planned: string;
    folders: { name: string; count?: string; on?: boolean }[];
    top: {
      /** "Elite Sports Academy". */
      name: string;
      via: string;
      viaAddress: string;
      address: string;
      subject: string;
      preview: string;
      time: string;
    };
    rows: AoMailRow[];
  };
  alt: string;
}

/** `aoEmailProof`: a tall email opens to its header; SPF, DKIM and the return path light up. */
export interface AoEmailProofSection extends SectionBase {
  _type: "aoEmailProof";
  label: string;
  title: string;
  titleMark: string;
  lead: string;
  records: { name: string; text: string }[];
  fine: string;
  mail: {
    subject: string;
    planned: string;
    name: string;
    to: string;
    time: string;
    rows: { label: string; value: string; chip?: string }[];
    brand: string;
    heading: string;
    text: string;
    groups: { name: string; when: string; tone: "warn" | "ok" | "bad" }[];
    button: string;
    sent: string;
    alt: string;
  };
}

/** `aoEmailSafe`: a test first, and a safe fallback. */
export interface AoEmailSafeSection extends SectionBase {
  _type: "aoEmailSafe";
  label: string;
  title: string;
  titleMark: string;
  lead: string;
  test: {
    chip: string;
    title: string;
    text: string;
    toLabel: string;
    to: string;
    button: string;
    alt: string;
  };
  fallback: {
    chip: string;
    title: string;
    text: string;
    name: string;
    address: string;
    alt: string;
  };
}

/* ─── whatsapp-number ─────────────────────────────────────────────────────────────────────── */

/** One message in the chat. */
export interface AoChatMessage {
  /** "in": from the academy; "out": the family's reply. */
  from: "in" | "out";
  text: string;
  time: string;
  receipt?: { title: string; text: string; amount: string };
}

/** `aoWaHero`: a tall WhatsApp chat in a phone; messages arrive with typing dots. */
export interface AoWaHeroSection extends AoHeroBase {
  _type: "aoWaHero";
  phone: { clock: string; name: string; account: string };
  days: { before: string; today: string };
  earlier: { text: string; time: string };
  messages: AoChatMessage[];
  alt: string;
}

/** One template card and where it ends. */
export interface AoTemplateCard {
  name: string;
  kind: string;
  languages: string;
  /** Where it stops: 0 Draft, 1 With WhatsApp, 2 Approved. */
  ends: 0 | 1 | 2;
}

/** `aoWaTemplates`: example templates slide across three lanes as the board comes into view. */
export interface AoWaTemplatesSection extends SectionBase {
  _type: "aoWaTemplates";
  label: string;
  title: string;
  titleMark: string;
  lead: string;
  lanes: { name: string; text: string }[];
  states: { draft: string; review: string; approved: string };
  cards: AoTemplateCard[];
  caption: string;
  rules: { title: string; text: string }[];
  alt: string;
}

export type LandAddOnsBrandSection =
  | AoDomainHeroSection
  | AoDomainThreadSection
  | AoDomainShowsSection
  | AoWhiteHeroSection
  | AoWhiteWallSection
  | AoWhiteChangesSection
  | AoEmailHeroSection
  | AoEmailProofSection
  | AoEmailSafeSection
  | AoWaHeroSection
  | AoWaTemplatesSection;
