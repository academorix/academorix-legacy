/**
 * New section types of the "orgs" area of the 2026-11 redesign: the Enterprise page
 * (`/enterprise`, boards LandEnterprise v2 P1–P3 and PhoneP1–P4, canvas v43), in the visitor's
 * theme (ACA-2328), for academy groups, federations and authorities. Each is
 * `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/orgs.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/orgs/`.
 *
 * Every word is here; numbers that live in code (plan capacity, prices, the data region) are filled
 * into the words by the document (`docs/land/orgs.ts`) from `@academorix/domain`, never typed.
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { ProductShot } from "../land.constant";

/** The small label over a section title: a slanted mark, the strong words, then a muted rest. */
export interface EntLabel {
  /** The strong words, e.g. "Academorix for Enterprise". */
  lead: string;
  /** Muted words after a middle dot, e.g. "Groups, federations and authorities". */
  rest?: string;
}

/** One line of the hero's "who this page is for" list. */
export interface EntAudience {
  icon: IconKey;
  title: string;
  text: string;
}

/** One of the three statements in the band under the hero (words in place of figures). */
export interface EntSay {
  title: string;
  text: string;
}

/** A figure on the roll-up's organization card ("616", "Active athletes"). */
export interface EntRollFigure {
  value: string;
  label: string;
}

/** One academy under the organization in the hero's roll-up (sample data). */
export interface EntRollAcademy {
  name: string;
  /** "live" draws the green chip, "setup" the set-up chip and a quieter card. */
  status: "live" | "setup";
  statusLabel: string;
  /** ISO country of the flag beside `place` (decorative: `place` names it). */
  country: string;
  /** "UAE · 3 branches". */
  place: string;
  athletes: string;
  /** The money chip: the base currency, its own currency (outlined in the mark colour), or none. */
  currency: { code: string; kind: "base" | "own" | "none" };
  /** The amount beside the chip; with no currency yet, the quiet words in its place (wide only). */
  money?: string;
  /** Wide screens: the line under the money ("Collected, last 30 days"). */
  note: string;
  /** Phones: the shorter words beside the money ("collected"). */
  notePhone?: string;
}

/**
 * The hero's roll-up: the organization card on top (two figures and the second currency on its
 * own line), wires down to its academies side by side (wide) or in a tree (phones), then a caption.
 * A drawing of sample data, described as one picture for assistive technology.
 */
export interface EntRollup {
  /** What the drawing shows, for people who cannot see it. */
  label: string;
  group: {
    name: string;
    meta: string;
    /** Phones: shorter meta ("Organization · 3 academies"). */
    metaPhone?: string;
    /** The time it was worked out ("16:32"). */
    asOf: string;
    figures: EntRollFigure[];
    own: { currency: string; value: string; text: string; textPhone?: string };
  };
  /** The unit after each academy's count ("athletes"). */
  athletesWord: string;
  academies: EntRollAcademy[];
  caption: string;
  captionPhone?: string;
}

/**
 * `entHero` — the top of the page: label, the page title (its `titleMark` words in the mark
 * colour), a sentence, the lime "Talk to us" and a quiet action, the roll-up on the right (no
 * screens in the hero), then who the page is for as a row of three cards.
 */
export interface EntHeroSection extends SectionBase {
  _type: "entHero";
  label: EntLabel;
  title: string;
  body: string;
  /** The first is the page's lime action (to the contact block), the second a quiet one. */
  ctas: Cta[];
  rollup: EntRollup;
  audienceLabel: string;
  audience: EntAudience[];
}

/** A product screen in the statements band: its caption above, the frame cut by the band. */
export interface EntScreen {
  label: string;
  status?: "beta";
  shot: ProductShot;
}

/**
 * `entSays` — the raised band under the hero: three statements, a sample-data caption, then two
 * product screens cut by the band's bottom edge (one on phones).
 */
export interface EntSaysSection extends SectionBase {
  _type: "entSays";
  /** Accessible name of the band. */
  label: string;
  says: EntSay[];
  caption: string;
  /** Phones: the caption for the one screen they show. */
  captionPhone: string;
  /** Wide screens: the organization home, then the command centre. */
  screens: EntScreen[];
  /** Phones: one screen, wider than the column and cut on two edges. */
  phoneScreen: EntScreen;
}

/** `entNext` — the previous / next cards of the page's group (from the product bar's data). */
export interface EntNextSection extends SectionBase {
  _type: "entNext";
}

/** One step of the set-up path: where its bar starts and how long it is, in % of the track. */
export interface EntTimelineStep {
  icon: IconKey;
  label: string;
  /** What the product does at this step; `{provider}` marks where the provider's mark and name go. */
  note: string;
  /** The provider named in the note (its one-colour mark, then its name). */
  provider?: { key: string; name: string };
  /** With Academorix, in set-up mode. */
  withStart: number;
  withWidth: number;
  /** Separate tools, one after another. Unset with `apartNote`: there is no such step. */
  apartStart?: number;
  apartWidth?: number;
  /** Words in place of the dotted line, e.g. "No level above the academy". */
  apartNote?: string;
}

/** A phase over the track: its name at its place, on the upper or the lower line. */
export interface EntPhase {
  label: string;
  /** % of the track. */
  at: number;
  /** On the lower line (so neighbouring names never touch). */
  low?: boolean;
  /** The phase the product works in (named in the foreground colour). */
  current?: boolean;
}

/**
 * `entTimeline` — "From sign-up to live", one chart in one panel: the set-up steps as the product
 * runs them in set-up mode (solid bars that overlap) beside the same steps with separate tools
 * (dotted lines, one after another), then the readiness check that opens the academy. The phases
 * sit over a coloured strip; the set-up mode phase is tinted down the tracks. Phones show the same
 * chart with each step's words folded under it. Illustrative, with no time scale, and labelled so.
 */
export interface EntTimelineSection extends SectionBase {
  _type: "entTimeline";
  label: EntLabel;
  title: string;
  /** The key: the solid bar, then the dotted line. */
  legend: { with: string; apart: string; label: string };
  /** Column heads: the step, the phases over the track, what the product does. */
  columns: { step: string; does: string };
  /** The phases over the track, each at its place; the second and third bound the tinted band. */
  phases: EntPhase[];
  steps: EntTimelineStep[];
  /** The last row: the readiness check pill, then "Live". */
  goLive: {
    icon: IconKey;
    label: string;
    note: string;
    check: string;
    /** Phones: the shorter pill ("Readiness check"). */
    checkPhone?: string;
    checkAt: number;
    live: string;
    liveAt: number;
  };
  /** What the chart says, for people who cannot see it. */
  chartLabel: string;
  /** The chip under the chart ("Typical set-up path, illustrative"). */
  sample: string;
  footnote: string;
}

/**
 * Where a cut screen sits on its card's top: its width at real size and its start inset (px). The
 * card's edges cut it; nothing scales.
 */
export interface EntCrop {
  width?: number;
  start?: number;
}

/**
 * A card's top without a screen: the place its words name, as a flag, the place and the provider
 * ("Helsinki, Finland", "Hetzner, Helsinki, Finland"). Used where no product screen shows that place yet.
 */
export interface EntLevelPlace {
  /** ISO 3166 code of the flag (kit/country-flag.tsx). */
  country: string;
  place: string;
  where: string;
}

/** One card of the organization level: a part of a screen cut by the card (or a place), then words. */
export interface EntLevelCard {
  title: string;
  body: string;
  /** A chip beside the title. */
  status?: "coming" | "beta";
  /** The screen part; a card without one draws `place`. */
  shot?: ProductShot;
  crop?: EntCrop;
  place?: EntLevelPlace;
}

/** `entLevel` — "What groups get": the organization level and the rules under it, in cards. */
export interface EntLevelSection extends SectionBase {
  _type: "entLevel";
  label: EntLabel;
  title: string;
  cards: EntLevelCard[];
  caption?: string;
}

/** One row of the residency ledger: what is kept, and where. */
export interface EntLedgerRow {
  title: string;
  body: string;
  where: string;
  whereNote?: string;
  /** Show the flag of the live data region beside `where`. */
  flag?: boolean;
}

/**
 * `entSecurity` — "Security and residency": words and points beside the residency ledger, then
 * what never rolls up to the organization and the certification status. The trust wording is being
 * rewritten by the design lane: everything here is content, easy to replace.
 */
export interface EntSecuritySection extends SectionBase {
  _type: "entSecurity";
  label: EntLabel;
  title: string;
  checks: string[];
  links: LinkRef[];
  ledgerLabel: string;
  /** The ledger's anchor (the product bar's "Data residency"). */
  ledgerAnchor?: string;
  /** The ledger's column heads. */
  ledgerHead: { what: string; where: string };
  ledger: EntLedgerRow[];
  never: { title: string; note?: string; items: string[] };
  cert: { title: string; chip: string; paragraphs: string[] };
}

/** One sample story: a part of a screen cut by the card, then who it is about and what happens. */
export interface EntCase {
  /** "Elite Sports Group · organization". */
  kicker: string;
  title: string;
  body: string;
  /** A chip beside "Sample" (the federation pilot is in beta). */
  status?: "beta";
  shot: ProductShot;
}

/** `entCases` — "Sample stories": cards about the invented group, in a row that scrolls. */
export interface EntCasesSection extends SectionBase {
  _type: "entCases";
  label: EntLabel;
  title: string;
  /** The chip on every card. */
  sample: string;
  /** Names of the previous and next buttons and of the row. */
  previous: string;
  next: string;
  listLabel: string;
  cases: EntCase[];
}

/** An option of the contact form's role list or academies choice. */
export interface EntOption {
  id: string;
  label: string;
  /** A shorter label where space is tight (the academies choice on wide screens). */
  short?: string;
}

/**
 * `entContact` — "Talk to us": what happens next, the plan in short (from the price book) and the
 * form (posted to `/api/forms/enterprise`). Common form words (name, email, server messages) come
 * from `siteSettings.forms.common`.
 */
export interface EntContactSection extends SectionBase {
  _type: "entContact";
  label: EntLabel;
  title: string;
  steps: string[];
  /** The plan in short; values are filled from the price book by the document. */
  plan: { label: string; rows: { term: string; value: string }[] };
  form: {
    organization: string;
    organizationPlaceholder: string;
    emailPlaceholder: string;
    role: string;
    rolePlaceholder: string;
    roles: EntOption[];
    academies: string;
    academyOptions: EntOption[];
    message: string;
    optional: string;
    messagePlaceholder: string;
    consent: string;
    submit: string;
    note: string;
    successTitle: string;
    /** `{email}` is the visitor's address. */
    successBody: string;
    errors: { organization: string; role: string; academies: string; consent: string };
  };
}

export type LandOrgsSection =
  | EntHeroSection
  | EntSaysSection
  | EntTimelineSection
  | EntLevelSection
  | EntSecuritySection
  | EntCasesSection
  | EntContactSection
  | EntNextSection;
