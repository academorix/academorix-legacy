/**
 * New section types of the "oversight" area of the 2026-11 redesign: the Academorix Oversight page
 * (`/oversight`, boards LandOversightP1–P4 and LandOversightPhoneP1–P5, canvas v43), in the
 * visitor's theme (ACA-2328), for sports authorities and federations, in beta by invitation. Each
 * is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/oversight.constant.ts` and
 * drawn by `apps/academorix/landing/src/components/land/sections/oversight/`.
 *
 * Every word is here. The authority in the pictures is invented (the National Youth Sport
 * Authority) and every figure in them is sample data; no real authority, emblem, flag or seal.
 * `anchor` is the section's in-page id, as the product bar lists it for the page.
 */
import type { Cta, SectionBase } from "../core.constant";
import type { ProductShot, ShipStatus } from "../land.constant";

/** The page's own small icon set (UI icons from @gravity-ui, mapped in the area's components). */
export type OvsIconKey =
  | "layers"
  | "checklist"
  | "building"
  | "persons"
  | "shield"
  | "lock"
  | "bell";

/** The small label over a title: a slanted mark, the strong words, then muted words. */
export interface OvsLabel {
  /** The strong words, e.g. "Know". */
  lead: string;
  /** Muted words after a middle dot, e.g. "Beta, by invitation". */
  rest?: string;
}

/** A boxed statement: a small kicker ("Today", "The worry"), a display line and a sentence. */
export interface OvsStatement {
  kicker: string;
  title: string;
  body: string;
}

/**
 * `ovsHero` — the national picture: the Oversight lockup (the kit's, named by the site copy) with
 * its "Beta · by invitation" chip, the page title with its `titleMark` words in the mark colour, a
 * sentence, "Request a briefing" (lime) and a quiet action, who it is for, and the command centre
 * (bare, in its tray, cut by the section's bottom edge).
 */
export interface OvsHeroSection extends SectionBase {
  _type: "ovsHero";
  title: string;
  body: string;
  ctas: Cta[];
  /** Accessible name of the phone's sticky bar that repeats the lime action. */
  stickyLabel: string;
  /** Accessible name of the audience list. */
  audienceLabel: string;
  audience: { icon: OvsIconKey; title: string; text: string }[];
  /** The command centre on wide screens. */
  shot: ProductShot;
  /** The same screen as the phone board crops it. */
  phoneShot?: ProductShot;
}

/** `ovsPain` — the note under the hero picture, a title and three "Today" statements. */
export interface OvsPainSection extends SectionBase {
  _type: "ovsPain";
  /** One line about the sample data, with the slanted bar of a caption. */
  note?: string;
  title: string;
  items: OvsStatement[];
}

/** One card of an `ovsCards` row: a part of a screen in its tray, then words. */
export interface OvsCard {
  title: string;
  body: string;
  shot: ProductShot;
  /** The `stage` shape's list draws this icon in a tile beside the title. */
  icon?: OvsIconKey;
}

/**
 * `ovsCards` — label and title beside a sentence, then three framed crops with words. `shape`
 * (PAGE-TYPES 20, sections change shape): `row` (the default) a centred head over three cards;
 * `shelf` the head beside its sentence over a full-bleed shelf that runs to the window's end edge;
 * `stack` the head on the start side (sticky) and the cards stacked on the end side, 5 to 7;
 * `stage` (LandOversight v52) the page's one inverse stage (Night on a light page, Paper on a
 * dark page), the words and the cards' titles as a list on the start side and `stageShot` (the command centre
 * with its lifted scorecard) on the end side.
 */
export interface OvsCardsSection extends SectionBase {
  _type: "ovsCards";
  label: OvsLabel;
  title: string;
  cards: OvsCard[];
  shape?: "row" | "shelf" | "stack" | "stage";
  /** The `stage` shape's picture (a light frame; the cards' own crops are not drawn). */
  stageShot?: ProductShot;
  /** The `shelf` shape's arrows: accessible names of the row and its previous / next buttons. */
  rail?: { region: string; previous: string; next: string };
}

/**
 * `ovsCases` — findings become cases: the eyebrow, title and sentence beside a short list of
 * checks (the board's compare row).
 */
export interface OvsCasesSection extends SectionBase {
  _type: "ovsCases";
  eyebrow: string;
  title: string;
  lede: string;
  items: string[];
}

/** `ovsPrivacy` — privacy by levels: the worry, the promise and its rules beside the screen, then what is never shown. */
export interface OvsPrivacySection extends SectionBase {
  _type: "ovsPrivacy";
  label: OvsLabel;
  worry: OvsStatement;
  title: string;
  checks: string[];
  shot: ProductShot;
  phoneShot?: ProductShot;
  never: {
    title: string;
    /** Beside the title, e.g. "Set by Academorix, not by a setting". */
    note: string;
    items: string[];
    footnote?: string;
  };
}

/** `ovsBuilt` — what is in the beta: three checklists, then more chips and the sign-in and map providers. */
export interface OvsBuiltSection extends SectionBase {
  _type: "ovsBuilt";
  label: OvsLabel;
  title: string;
  note?: string;
  columns: { icon: OvsIconKey; title: string; items: string[] }[];
  also: { label: string; items: string[] };
  /** Providers by name only, as the product's code lists them. */
  providers: { label: string; items: string[] };
}

/** `ovsCase` — a sample story: the academy's screens beside a dated timeline. */
export interface OvsCaseSection extends SectionBase {
  _type: "ovsCase";
  label: OvsLabel;
  title: string;
  shot: ProductShot;
  phoneShot?: ProductShot;
  /** The sample academy in one line, e.g. "Elite Sports Academy · 3 branches · 412 athletes". */
  meta: string;
  caseTitle: string;
  body: string;
  timeline: { when: string; text: string }[];
}

/** `ovsStart` — from a briefing to a pilot: four steps, pricing in short, and the questions. */
export interface OvsStartSection extends SectionBase {
  _type: "ovsStart";
  label: OvsLabel;
  title: string;
  steps: { number: string; status: Exclude<ShipStatus, "shipped">; title: string; body: string }[];
  askedTitle: string;
  plan: {
    title: string;
    status?: Exclude<ShipStatus, "shipped">;
    rows: { term: string; value: string }[];
  };
  faq: { q: string; a: string }[];
}

/** A choice the briefing form sends by its id. */
export interface OvsOption {
  id: string;
  label: string;
}

/** `ovsBriefing` — "Request a briefing": who reads it, the next steps and the form. */
export interface OvsBriefingSection extends SectionBase {
  _type: "ovsBriefing";
  label: OvsLabel;
  title: string;
  steps: string[];
  form: {
    namePlaceholder: string;
    emailPlaceholder: string;
    organization: string;
    organizationPlaceholder: string;
    role: string;
    rolePlaceholder: string;
    roles: OvsOption[];
    scope: string;
    scopeOptions: OvsOption[];
    message: string;
    optional: string;
    messagePlaceholder: string;
    consent: string;
    submit: string;
    note: string;
    successTitle: string;
    /** `{email}` is the visitor's address. */
    successBody: string;
    errors: { organization: string; role: string; scope: string; consent: string };
  };
}

/**
 * `ovsNext` — the previous / next cards of the page's sibling group ("For authorities"), from the
 * product bar's data, on the page's night. No words of its own.
 */
export interface OvsNextSection extends SectionBase {
  _type: "ovsNext";
}

export type LandOversightSection =
  | OvsHeroSection
  | OvsPainSection
  | OvsCardsSection
  | OvsCasesSection
  | OvsPrivacySection
  | OvsBuiltSection
  | OvsCaseSection
  | OvsStartSection
  | OvsBriefingSection
  | OvsNextSection;
