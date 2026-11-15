/**
 * New section types of the "orgs" area of the 2026-11 redesign: the Enterprise page
 * (`/enterprise`, boards LandEnterpriseP1–P3 and LandEnterprisePhoneP1–P4), a dark page for academy
 * groups, federations and authorities. Each is `{ _type, _key, ...fields }` extending `SectionBase`;
 * mirrored in `apps/studio/schemaTypes/sections/land/orgs.ts` and drawn by
 * `apps/web/components/land/sections/orgs/`.
 *
 * Every word is here; numbers that live in code (plan capacity, prices, the data region) are filled
 * into the words by the document (`docs/land/orgs.ts`) from `@academorix/domain`, never typed.
 */
import type { Cta, LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { ProductShot } from "../land";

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

/** A pill pinned to the hero scene that names one of its screens ("Organization home"). */
export interface EntPin {
  label: string;
}

/** One of the three statements under the hero (words in place of figures). */
export interface EntSay {
  title: string;
  text: string;
}

/**
 * `entHero` — the top of the page: label, the page title (its `titleMark` words in the mark
 * colour), a sentence, two actions, who the page is for, the tilted scene of two screens (desktop)
 * or two stacked screens (phone), the scene's caption and three statements.
 */
export interface EntHeroSection extends SectionBase {
  _type: "entHero";
  label: EntLabel;
  title: string;
  body: string;
  /** The first is the page's lime action (to the contact block), the second a quiet one. */
  ctas: Cta[];
  audienceLabel: string;
  audience: EntAudience[];
  /** The scene on wide screens: the organization home behind, the command centre in front. */
  scene: { back: ProductShot; front: ProductShot; backPin?: string; frontPin?: string };
  /** The same two screens as the phone board crops them. */
  phoneScene: { back: ProductShot; front: ProductShot };
  caption: string;
  /** Accessible name of the band under the hero (caption, statements). */
  saysLabel: string;
  says: EntSay[];
}

/** One step of the set-up path: where its bar starts and how long it is, in % of the track. */
export interface EntTimelineStep {
  icon: IconKey;
  label: string;
  /** What the product does at this step. */
  note: string;
  /** With Academorix, in set-up mode. */
  withStart: number;
  withWidth: number;
  /** Separate tools, one after another. Unset with `apartNote`: there is no such step. */
  apartStart?: number;
  apartWidth?: number;
  /** Words in place of the dotted line, e.g. "No level above the academy". */
  apartNote?: string;
}

/**
 * `entTimeline` — "From sign-up to live": the set-up steps as the product runs them in set-up
 * mode (solid bars that overlap) beside the same steps with separate tools (dotted lines, one after
 * another), then the readiness check that opens the academy. Illustrative, with no time scale,
 * and labelled so.
 */
export interface EntTimelineSection extends SectionBase {
  _type: "entTimeline";
  label: EntLabel;
  title: string;
  /** The key: the solid bar, then the dotted line. */
  legend: { with: string; apart: string; label: string };
  /** Column heads: the step, the phases over the track, what the product does. */
  columns: { step: string; does: string };
  /** The phases over the track, each at its place (% of the track). */
  phases: { label: string; at: number }[];
  steps: EntTimelineStep[];
  /** The last row: the readiness check pill, then "Live". */
  goLive: {
    icon: IconKey;
    label: string;
    note: string;
    check: string;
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

/** One card of the organization level: a fragment of the product on the stage, then words. */
export interface EntLevelCard {
  title: string;
  body: string;
  /** A chip beside the title. */
  status?: "coming" | "beta";
  shot: ProductShot;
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
  ledger: EntLedgerRow[];
  never: { title: string; note?: string; items: string[] };
  cert: { title: string; chip: string; paragraphs: string[] };
}

/** One sample story: a fragment of the product, then who it is about and what happens. */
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
  | EntTimelineSection
  | EntLevelSection
  | EntSecuritySection
  | EntCasesSection
  | EntContactSection;
