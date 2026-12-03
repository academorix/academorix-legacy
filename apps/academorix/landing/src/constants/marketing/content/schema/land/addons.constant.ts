/**
 * New section types of the "addons" area of the 2026-11 redesign: the sixteen add-on pages at
 * `/pricing/add-ons/<slug>` (design source: `academorix-design-canvases/landing-addons-canvas`).
 * Each is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/addons.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/addons/` (see its README for the pattern).
 *
 * One document per add-on: a `page` document with slug `add-on-<slug>` and path
 * `/pricing/add-ons/<slug>` (a new Sanity document type would need `DocTypeMap`, `local.ts`, the
 * sitemap and the studio structure: reported to the foundation). Its sections:
 *
 *   hero (`addOnHero`, or the page's own `ao<Name>Hero`) · the page's signature sections ·
 *   `addOnFeatures` (words of a page not drawn yet) · `addOnNeeds` · `addOnPricing` ·
 *   `addOnQuestions` · `addOnRelated` · `cta` (the closing band, a core section)
 *
 * Prices are never typed: the capsule and the table are written from the price book when the
 * snapshot is built (`docs/land/addons-prices.ts`).
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { ShipStatus } from "../land.constant";
import type { LandAddOnsBSection } from "./addons-b.constant";

export type * from "./addons-b.constant";
import type { LandAddOnsBrandSection } from "./addons-brand.constant";

export type * from "./addons-brand.constant";
import type { LandAddOnsStudioSection } from "./addons-studio.constant";

export type * from "./addons-studio.constant";

/** The sixteen pages. */
export type AddOnSlugKey =
  | "own-domain"
  | "white-label"
  | "email-sender"
  | "whatsapp-number"
  | "sms-sender"
  | "store-app"
  | "video-analysis"
  | "payroll-wps"
  | "e-signatures"
  | "developer-api"
  | "live-streaming"
  | "ads-connector"
  | "background-check"
  | "showcase-studio"
  | "shop"
  | "workforce";

/** How an add-on stands on one plan: included (a tick), not sold (a dash), a price or a number. */
export interface AoPriceCell {
  text: string;
  kind?: "yes" | "no" | "price";
}

/** "Price by plan": plans as columns, the price book's value in each cell. */
export interface AoPriceTable {
  /** Screen-reader caption. */
  caption: string;
  /** The first column's heading ("Prices in UAE dirhams"). */
  corner: string;
  /** Plan names, from the price book. */
  columns: string[];
  rows: { label: string; cells: AoPriceCell[] }[];
  /** The fine line under the table ("Prices exclude VAT; VAT is added where the law requires it."). */
  note: string;
}

/** The price capsule: a big figure, what follows it, and the lines beside it. */
export interface AoCapsule {
  lead: string;
  /** What follows the figure; absent when the figure stands alone ("At checkout"). */
  leadNote?: string;
  lines: string[];
}

/** The words of the "Tell me when it is ready" dialog (a Coming add-on). */
export interface AoNotify {
  /** The button that opens it. */
  button: string;
  title: string;
  body: string;
  label: string;
  placeholder: string;
  submit: string;
  /** The thank-you title (the form gives way to it). */
  doneTitle: string;
  /** Under the thank-you title; `{email}` is the address ("One email to {email} when Live streaming is ready."). */
  done: string;
  invalid: string;
  /** The button after a server error. */
  retry: string;
  /** For assistive technology while the address goes. */
  sending: string;
  close: string;
  /** The newsletter list the address joins (`/api/forms/newsletter`). */
  list: `addon-${AddOnSlugKey}`;
}

/** The page's sub-navigation: it takes the header's place once the hero has scrolled away. */
export interface AoSubnav {
  /** Accessible name of the bar: the add-on's name. */
  label: string;
  overview: string;
  need: string;
  pricing: string;
  questions: string;
}

/** What every add-on hero has: identity, the one-line promise, the capsule and the action. */
export interface AoHeroBase extends SectionBase {
  slug: AddOnSlugKey;
  /** The add-on's name ("Payroll and WPS"). */
  name: string;
  /** From the add-on's launch state in the price book (the content file's own state backs it up). */
  status: ShipStatus;
  /** "Add-on". */
  chip: string;
  /** "Add-on · built by Academorix". */
  built: string;
  /** "All add-ons". */
  back: LinkRef;
  title: string;
  body: string;
  capsule: AoCapsule;
  /** Live: the page's one lime action ("Book a demo"). Coming: none (the notify button stands in). */
  action?: Cta;
  /** "See all add-ons". */
  all: LinkRef;
  /** A Coming add-on: "Tell me when it is ready" and the words of its dialog. */
  notify?: AoNotify;
  /** "We are building it and have no date to share yet." (Coming). */
  comingNote?: string;
  subnav: AoSubnav;
}

/** `addOnHero`: the generic hero (words and capsule); a page's own hero type replaces it. */
export interface AddOnHeroSection extends AoHeroBase {
  _type: "addOnHero";
}

/** One payslip in the fan (a fictional person; a masked bank line). */
export interface AoPayslip {
  name: string;
  /** "Head coach · Downtown Sports Park". */
  role: string;
  net: string;
  /** "Payslip, November 2026". */
  period: string;
  lines: { label: string; value: string; total?: boolean }[];
  /** "AE33 •••• 8812". */
  bank: string;
  /** "MOL •••• 0050". */
  mol: string;
}

/** `aoPayrollHero` (payroll-wps): headline and capsule, a fan of four payslips and the WPS stamp. */
export interface AoPayrollHeroSection extends AoHeroBase {
  _type: "aoPayrollHero";
  payslips: AoPayslip[];
  stamp: { title: string; people: number; text: string };
  /** What the fan shows, for people who cannot see it. */
  alt: string;
}

/** One move of the pay run. */
export interface AoRunMove {
  step: string;
  /** "Move 1". */
  move: string;
  who: string;
  text: string;
}

/** `aoPayrollRun` (payroll-wps): one pay run card travels four moves; the audit line under Exported. */
export interface AoPayrollRunSection extends AoPayrollBase {
  _type: "aoPayrollRun";
  run: {
    id: string;
    title: string;
    people: number;
    peopleWord: string;
    net: string;
    netWord: string;
    bankLine: string;
    payslip: string;
  };
  moves: AoRunMove[];
  audit: {
    title: string;
    meta: string;
    fileLabel: string;
    file: string;
    reasonLabel: string;
    reason: string;
    note: string;
  };
  alt: string;
  auditAlt: string;
}

interface AoPayrollBase extends SectionBase {
  label: string;
  title: string;
}

/** One person on the ledger. */
export interface AoLedgerRow {
  /** Not drawn: a person shows their cast character (`LandPerson`), never initials. Kept for stored content. */
  initials?: string;
  name: string;
  role: string;
  base: string;
  session: string;
  sessionNote?: string;
  deductions: string;
  net: string;
  bank: string;
  mol: string;
}

/** `aoPayrollLedger` (payroll-wps): the November ledger with masked bank lines, and earlier runs. */
export interface AoPayrollLedgerSection extends AoPayrollBase {
  _type: "aoPayrollLedger";
  body: string;
  checks: string[];
  columns: {
    person: string;
    base: string;
    session: string;
    deductions: string;
    net: string;
    bank: string;
  };
  rows: AoLedgerRow[];
  total: { label: string; note: string; deductions: string; net: string; gross: string };
  runs: { id: string; paid: string; net: string; period: string; file: string }[];
  alt: string;
}

/** `addOnFeatures`: the words of a page's body while its own sections are not drawn yet. */
export interface AddOnFeaturesSection extends SectionBase {
  _type: "addOnFeatures";
  title: string;
  items: {
    label: string;
    title: string;
    titleMark?: string;
    body: string;
    points: string[];
    caption?: string;
  }[];
}

/** `addOnNeeds`: "What you need", three boxes: the plan, the steps, who can see what. */
export interface AddOnNeedsSection extends SectionBase {
  _type: "addOnNeeds";
  label: string;
  title: string;
  plan: { title: string; text: string };
  /** The plans the add-on is open to, as chips (names from the price book). */
  plans: string[];
  /** Absent where the content file holds the steps as flat text (the page's own section draws them). */
  steps?: { title: string; items: { title: string; text: string }[] };
  third?: { title: string; text?: string; rows: { what: string; who: string }[] };
}

/** `addOnPricing`: "Price by plan", from the price book. */
export interface AddOnPricingSection extends SectionBase {
  _type: "addOnPricing";
  label: string;
  title: string;
  table: AoPriceTable;
  /** The cell words for "Included" ticks are the cell's own text. */
}

/** `addOnQuestions`: the add-on's questions, the kit's disclosure list. */
export interface AddOnQuestionsSection extends SectionBase {
  _type: "addOnQuestions";
  label: string;
  title: string;
  items: { q: string; a: string }[];
}

/** `addOnRelated`: other add-ons, one card each (their own name, line and price). */
export interface AddOnRelatedSection extends SectionBase {
  _type: "addOnRelated";
  title: string;
  /** "See all add-ons". */
  all: LinkRef;
  /** "How it works". */
  how: string;
  items: {
    slug: AddOnSlugKey;
    name: string;
    body: string;
    status: ShipStatus;
    price: string;
    needs: string;
  }[];
}

/* ─── developer-api, live-streaming, ads-connector, background-check (boards LandAddOn<Name>P1 / P2) ─── */

/** A state drawn in a mock screen: its word and tone (the word always travels with the tone). */
export interface AoTone {
  text: string;
  tone?: "ok" | "warn" | "bad" | "none";
}

/** `aoDevApiHero` (developer-api): an editor and a terminal on a Night stage, a signed webhook below. */
export interface AoDevApiHeroSection extends AoHeroBase {
  _type: "aoDevApiHero";
  window: {
    tab: string;
    path: string;
    send: string;
    /** The request, typed line by line (`verb` and `key` are the coloured first word). */
    request: { verb?: string; key?: string; text: string }[];
    responseLabel: string;
    status: string;
    ms: number;
    msUnit: string;
    body: string[];
    never: string;
    hookLabel: string;
    event: string;
    from: string;
    fromNote: string;
    system: string;
    host: string;
    answer: string;
    log: { time: string; event: string; result: string }[];
  };
  /** What the window shows, for people who cannot see it. */
  alt: string;
}

/** `aoDevApiKeys` (developer-api): the key list and what a key can call. */
export interface AoDevApiKeysSection extends SectionBase {
  _type: "aoDevApiKeys";
  label: string;
  body: string;
  points: string[];
  keys: {
    title: string;
    create: string;
    items: {
      name: string;
      value: string;
      state: AoTone;
      access: string;
      lastUsed: string;
      selected?: boolean;
    }[];
    made: {
      title: string;
      name: string;
      value: string;
      copy: string;
      area: string;
      note: string;
    };
  };
  calls: {
    title: string;
    chip: string;
    columns: { method: string; endpoint: string; needs: string; key: string };
    rows: { method: string; write?: boolean; path: string; needs: string; key: AoTone }[];
    setTitle: string;
    scopes: { area: string; level: number }[];
    notice: string;
  };
  /** Segment words: none, read, read and write (the level index above points into this list). */
  levels: string[];
  alt: string;
  callsAlt: string;
}

/** `aoDevApiWebhooks` (developer-api): a delivery rail of eight attempts per event. */
export interface AoDevApiWebhooksSection extends SectionBase {
  _type: "aoDevApiWebhooks";
  label: string;
  body: string;
  columns: { event: string; attempts: string; state: string };
  rows: {
    event: string;
    meta: string;
    attempts: ("ok" | "warn" | "bad" | "none")[];
    state: AoTone;
    replay?: string;
  }[];
  stats: { big: string; text: string }[];
  alt: string;
}

/** `aoDevApiRequests` (developer-api): the request log, an answer with private fields masked, the meter. */
export interface AoDevApiRequestsSection extends SectionBase {
  _type: "aoDevApiRequests";
  label: string;
  body: string;
  points: string[];
  log: {
    title: string;
    count: string;
    columns: { time: string; request: string; answer: string; took: string };
    rows: { time: string; request: string; key: string; answer: AoTone; took: string }[];
  };
  answer: { title: string; lines: string[]; note: string };
  meter: {
    title: string;
    big: string;
    text: string;
    marks: string[];
    note: string;
    percent: number;
  };
  logAlt: string;
  answerAlt: string;
  meterAlt: string;
}

/** `aoLiveHero` (live-streaming): a framed player (a drawing of the planned view) and the families-only rail. */
export interface AoLiveHeroSection extends AoHeroBase {
  _type: "aoLiveHero";
  player: {
    status: string;
    title: string;
    views: { count: number; label: string };
    time: string;
    total: string;
    chip: string;
    play: string;
  };
  rail: {
    title: string;
    sub: string;
    /** `initials` is not drawn (the writer shows their cast character); kept for stored content. */
    messages: { initials?: string; name: string; role: string; text: string; held?: string }[];
    placeholder: string;
    reactions: string[];
  };
  caption: string;
  alt: string;
  railAlt: string;
}

/** `aoLiveWatch` (live-streaming): who gets through the gate, and four rules. */
export interface AoLiveWatchSection extends SectionBase {
  _type: "aoLiveWatch";
  label: string;
  body: string;
  facts: { icon: "streams" | "replays" | "comments" | "report"; title: string; text: string }[];
  gate: {
    title: string;
    caption: string;
    rows: {
      who: string;
      people: string[];
      title: string;
      sub: string;
      allowed: boolean;
      state: string;
    }[];
  };
  alt: string;
}

/** `aoLiveReplays` (live-streaming): a shelf of replay cards, each with the day it is deleted. */
export interface AoLiveReplaysSection extends SectionBase {
  _type: "aoLiveReplays";
  label: string;
  body: string;
  shelf: { region: string; previous: string; next: string };
  cards: {
    title: string;
    when: string;
    note: string;
    length: string;
    badge: string;
    review?: boolean;
    thumb: "pitch" | "training" | "pool";
    progress: number;
    alt: string;
  }[];
  note: string;
}

/**
 * `aoAdsHero` (ads-connector, board LandAddOnAdsConnectorV2P1): the New boost drawer at its audience
 * step (the area around a venue and the locked under-18 row) beside the advert's preview.
 */
export interface AoAdsHeroSection extends AoHeroBase {
  _type: "aoAdsHero";
  boost: {
    /** "New boost". */
    title: string;
    /** "Marketing · Ads · Meta". */
    crumb: string;
    /** The flow's five steps; `current` is the one drawn (0-based). */
    steps: string[];
    current: number;
    question: string;
    area: { title: string; note: string };
    lock: { title: string; note: string; chip: string };
    ad: {
      academy: string;
      sponsored: string;
      text: string;
      host: string;
      headline: string;
      cta: string;
    };
    caption: string;
  };
  alt: string;
}

/** `aoAdsSteps` (ads-connector): how a boost works, four steps, each with a small live part. */
export interface AoAdsStepsSection extends SectionBase {
  _type: "aoAdsSteps";
  label: string;
  body?: string;
  steps: { title: string; text: string }[];
  connect: { name: string; sub: string; chip: string; line: string };
  promote: { question: string; options: string[] };
  consent: { title: string; rows: { name: string; state: string; ok: boolean }[] };
  results: { name: string; chip: string; stats: { label: string; value: string }[] };
}

/** `aoAdsChannels` (ads-connector): works with Meta, on Facebook and Instagram (Meta only). */
export interface AoAdsChannelsSection extends SectionBase {
  _type: "aoAdsChannels";
  label: string;
  body?: string;
  meta: { name: string; text: string; note: string };
}

/** `aoAdsMoney` (ads-connector): who pays whom; Academorix never holds ad money. */
export interface AoAdsMoneySection extends SectionBase {
  _type: "aoAdsMoney";
  label: string;
  body: string;
  academy: { title: string; text: string };
  lines: { title: string; text: string }[];
  payee: { title: string; text: string };
  never: { title: string; text: string };
  alt: string;
}

/** `aoAdsLeaves` (ads-connector): what is sent, what is never sent, lead forms. */
export interface AoAdsLeavesSection extends SectionBase {
  _type: "aoAdsLeaves";
  label: string;
  body: string;
  sent: { tag: string; title: string; items: { title: string; text: string; code?: string }[] };
  never: { tag: string; title: string; items: { title: string; text: string }[] };
  extra: { title: string; text: string };
  sentAlt: string;
  neverAlt: string;
}

/** `aoAdsConsent` (ads-connector): the wording an adult reads before saying yes, on the lime stage. */
export interface AoAdsConsentSection extends SectionBase {
  _type: "aoAdsConsent";
  label: string;
  body: string;
  tag: string;
  quote: string;
  source: string;
}

/** `aoBgHero` (background-check): a credential card turns from Requested to Clear beside a timeline. */
export interface AoBgHeroSection extends AoHeroBase {
  _type: "aoBgHero";
  card: {
    title: string;
    sub: string;
    /** Not drawn: a person shows their cast character (`LandPerson`), never initials. Kept for stored content. */
    initials?: string;
    person: string;
    role: string;
    statusLabel: string;
    referenceLabel: string;
    front: { status: string; reference: string };
    back: { status: string; valid: string; reference: string };
  };
  timeline: { title: string; text: string }[];
  alt: string;
}

/** One cell of the credentials table: a state, its date line and an action. */
export interface AoCredCell extends AoTone {
  note?: string;
  extra?: string;
  action?: string;
}

/** `aoBgCredentials` (background-check): the staff list with checks, licences and first aid, on a Night stage. */
export interface AoBgCredentialsSection extends SectionBase {
  _type: "aoBgCredentials";
  label: string;
  body: string;
  stats: { n: string; label: string; text: string; tone: "plain" | "ok" | "warn" | "bad" }[];
  columns: { person: string; check: string; licence: string; firstAid: string };
  rows: {
    /** Not drawn: a person shows their cast character (`LandPerson`), never initials. Kept for stored content. */
    initials?: string;
    name: string;
    role: string;
    flag?: string;
    selected?: boolean;
    check: AoCredCell;
    licence: AoCredCell;
    firstAid: AoCredCell;
  }[];
  reminder: { title: string; text: string; action: string };
  keeps: { label: string; last4: string; text: string };
  stays: { label: string; text: string };
  alt: string;
}

/** `aoBgPrivacy` (background-check): only the last four of a reference are kept. */
export interface AoBgPrivacySection extends SectionBase {
  _type: "aoBgPrivacy";
  label: string;
  body: string;
  field: { label: string; last4: string; note: string };
  everywhere: string;
  who: { title: string; rows: { what: string; who: string }[] };
  alt: string;
}

export type LandAddOnsSection =
  | LandAddOnsBSection
  | LandAddOnsStudioSection
  | LandAddOnsBrandSection
  | AddOnHeroSection
  | AoPayrollHeroSection
  | AoPayrollRunSection
  | AoPayrollLedgerSection
  | AddOnFeaturesSection
  | AddOnNeedsSection
  | AddOnPricingSection
  | AddOnQuestionsSection
  | AddOnRelatedSection
  | AoDevApiHeroSection
  | AoDevApiKeysSection
  | AoDevApiWebhooksSection
  | AoDevApiRequestsSection
  | AoLiveHeroSection
  | AoLiveWatchSection
  | AoLiveReplaysSection
  | AoAdsHeroSection
  | AoAdsStepsSection
  | AoAdsChannelsSection
  | AoAdsMoneySection
  | AoAdsLeavesSection
  | AoAdsConsentSection
  | AoBgHeroSection
  | AoBgCredentialsSection
  | AoBgPrivacySection;
