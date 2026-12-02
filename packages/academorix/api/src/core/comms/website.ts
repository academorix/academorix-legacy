/**
 * Website control (Ops > Website) — the contract. Served by `services/sites/website`.
 *
 *   - Promotions: announcement bars, pricing callouts and page banners with words per language,
 *     targets, a schedule, a priority and a live number source. A state machine with a second
 *     operator's approval. The public read answers what to show on a page now.
 *   - Status chips: Live · Beta by invitation · Coming per page / topic, with a reason and history.
 *   - Providers: the product's own status (locked, from the code) and the site's wording and
 *     subprocessor facts.
 *   - The price catalogue: the public read (price book per currency, two-decimal strings per
 *     language) and the operator's versioned record (draft, approval, effective date, Stripe dry run).
 *
 * Reads: every operator. Writes: the roster capability `website`; approving, pausing, ending,
 * scheduling and setting a status or provider need a fresh second factor and a reason (10–500).
 * Operators never come from the client; the public reads need no sign-in.
 */

/**
 * The languages whose WORDS an editor writes in Ops (promotion copy, status notes, provider wording,
 * header button labels): English, Arabic and Russian. Every other site language shows the English
 * words there (`asLocale` in the service, `copyLocale` on the landing); it never throws.
 */
export type WebsiteLocale = "en" | "ar" | "ru";

/**
 * The languages of the site, in the landing's order (`apps/academorix/landing/src/functions/i18n/locale.function.ts` `LOCALES`). The
 * language of a page document equals the URL prefix (`/hi/pricing` is `language: "hi"`; English is
 * unprefixed). Page-level status in Ops (Pages, page detail, structure, activity, publish and schedule)
 * covers all of them.
 */
export type WebsiteContentLocale =
  | "en"
  | "ar"
  | "hi"
  | "ur"
  | "bn"
  | "ml"
  | "fil"
  | "fa"
  | "ru"
  | "zh-hans"
  | "fr"
  | "es"
  | "pt-br"
  | "de"
  | "tr";

export interface WebsiteLocaleInfo {
  id: WebsiteContentLocale;
  /** A native reader has not read this language yet (the site shows a "Beta" chip). */
  beta: boolean;
}

/**
 * THE shared list of site languages (fifteen). Two copies mirror it because they cannot import this
 * package: `SITE_LOCALES` in the website service's `locales.ts` and `LOCALES` + `LOCALE_META` in the
 * landing's `apps/academorix/landing/src/functions/i18n/locale.function.ts`. The service's `locales.test.ts` reads the source of all three
 * (and this file's `WebsiteContentLocale` union) and fails on any difference in ids, order or Beta flags.
 * Ops imports it directly (`apps/academorix/ops/src/functions/website/site-languages.function.ts`); the Studio desk list
 * (`apps/academorix/cms/src/constants/env.constant.ts` `LANGUAGES`) is kept in step by hand. Every language except English and Arabic
 * is Beta.
 */
export const WEBSITE_LOCALES: readonly WebsiteLocaleInfo[] = [
  { id: "en", beta: false },
  { id: "ar", beta: false },
  { id: "hi", beta: true },
  { id: "ur", beta: true },
  { id: "bn", beta: true },
  { id: "ml", beta: true },
  { id: "fil", beta: true },
  { id: "fa", beta: true },
  { id: "ru", beta: true },
  { id: "zh-hans", beta: true },
  { id: "fr", beta: true },
  { id: "es", beta: true },
  { id: "pt-br", beta: true },
  { id: "de", beta: true },
  { id: "tr", beta: true },
];

/** The page-level language ids, in order. */
export const WEBSITE_LOCALE_IDS: readonly WebsiteContentLocale[] = WEBSITE_LOCALES.map((l) => l.id);

export const isWebsiteContentLocale = (v: unknown): v is WebsiteContentLocale =>
  typeof v === "string" && (WEBSITE_LOCALE_IDS as readonly string[]).includes(v);

/** Which words a language reads where editors write only en, ar and ru: its own, else English. */
export const wordingLocaleOf = (v: unknown): WebsiteLocale => (v === "ar" || v === "ru" ? v : "en");
export type PromotionKind = "announcement_bar" | "pricing_callout" | "page_banner";
export type PromotionLiveSource = "none" | "founding_places_left";
/** Stored states. */
export type PromotionState = "draft" | "submitted" | "approved" | "rejected" | "paused" | "ended";
/** What it is doing now: scheduled and live come from the clock. */
export type PromotionShownState = PromotionState | "scheduled" | "live";
export type WebsiteCurrency = "AED" | "SAR" | "USD";
/**
 * The currencies a promotion's prices are written in (ACA-2488): the catalogue's (AED, SAR, USD)
 * and the other Gulf currencies the landing prices in, from the price books billing charges.
 */
export type PromotionCurrency = WebsiteCurrency | "QAR" | "KWD" | "BHD" | "OMR";
export const PROMOTION_CURRENCIES: readonly PromotionCurrency[] = [
  "AED",
  "SAR",
  "USD",
  "QAR",
  "KWD",
  "BHD",
  "OMR",
];

export interface PromotionCopyLocale {
  /** The lime tag (at most 24 characters). */
  tag?: string;
  /** The sentence; placeholders `{price}` `{list}` `{months}` `{plan}` `{places}` `{placesLeft}`. */
  text?: string;
  linkLabel?: string;
  dismissLabel?: string;
  ariaLabel?: string;
}
export type PromotionCopy = Partial<Record<WebsiteLocale, PromotionCopyLocale>>;

export interface PromotionTargets {
  mode: "all" | "groups" | "paths";
  /** Path groups, e.g. `/product` (the page and everything under it). */
  groups: string[];
  paths: string[];
  excludePaths: string[];
}

export interface WebsitePromotion {
  id: string;
  key: string;
  revision: number;
  revisionOf: string | null;
  name: string;
  kind: PromotionKind;
  copy: PromotionCopy;
  linkHref: string;
  targets: PromotionTargets;
  startsAt: string | null;
  endsAt: string | null;
  priority: number;
  liveSource: PromotionLiveSource;
  offerKey: string;
  state: PromotionState;
  shownState: PromotionShownState;
  missingLocales: WebsiteLocale[];
  rejectionReason: string | null;
  supersededAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  pausedAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  /** Announcement bars only: whether it wins where bars overlap, and which it overlaps. */
  clash: { winning: boolean; clashesWith: string[] } | null;
  /** The viewer may approve it now (holds `website`, it is submitted, and they did not submit it). */
  canApprove: boolean;
}

export interface WebsitePromotionInput {
  name?: string;
  kind?: PromotionKind;
  copy?: PromotionCopy;
  linkHref?: string;
  targets?: PromotionTargets;
  /** ISO 8601. */
  startsAt?: string | null;
  endsAt?: string | null;
  /** 0–1000; the highest announcement bar wins a page. */
  priority?: number;
  liveSource?: PromotionLiveSource;
  offerKey?: string;
}

export interface WebsitePromotionQuery {
  /** A stored state, or `scheduled` / `live`. */
  state?: PromotionShownState;
  kind?: PromotionKind;
  /** Only promotions that target this page path. */
  path?: string;
  q?: string;
}

export interface WebsiteChange {
  id: string;
  action: string;
  from: string | null;
  to: string | null;
  /** Field names only, never values. */
  fields: string[];
  version: number | null;
  reason: string | null;
  actorUserId: string;
  at: string;
}

// --- public reads --------------------------------------------------------------------------------

export interface PublicPromotion {
  key: string;
  kind: PromotionKind;
  priority: number;
  /** The language the words are in (English where the asked one has none). */
  locale: WebsiteLocale;
  tag: string;
  /** Placeholders already filled on the server. */
  text: string;
  linkLabel: string;
  href: string;
  dismissLabel: string;
  ariaLabel: string;
  endsAt: string | null;
  /** Changes when the promotion is revised: a visitor who dismissed an earlier one sees the new one. */
  dismissKey: string;
  /**
   * The sentence in each promotion currency, placeholders filled like `text` (ACA-2488); a currency
   * it cannot be written in is absent. Optional: an older backend does not send it.
   */
  textByCurrency?: Partial<Record<PromotionCurrency, string>>;
}

export interface PublicPromotions {
  path: string;
  locale: WebsiteLocale;
  generatedAt: string;
  promotions: PublicPromotion[];
  cacheControl: string;
}

export interface AmountWire {
  /** Integer minor units. */
  amountMinor: number;
  /** Two decimals, per language: "AED 449.00". */
  formatted: Record<WebsiteLocale, string>;
}
export type AmountsWire = Partial<Record<WebsiteCurrency, AmountWire>>;

export interface CatalogueWirePlan {
  id: string;
  priceFrom: boolean;
  monthly: AmountsWire | null;
  /** What a yearly period is charged. */
  yearly: AmountsWire | null;
  annualMonthsCharged: number;
  capacity: {
    athletes: number;
    athleteTolerancePct: number;
    academies: number;
    branches: number | null;
    staffLogins: number | null;
  };
  athleteOverage: AmountsWire | null;
  allowances: Record<string, number>;
  includedAddOns: string[];
  payFeeBps: number;
  support: { level: string; hoursEst: number; words: string };
  minimumTermMonths: number;
}

export interface CatalogueWireAddOnOnPlan {
  /** included · price · contract · not_sold */
  kind: string;
  amount?: AmountsWire | null;
  setup?: AmountsWire | null;
  includedUnits?: number | null;
  quantity?: number | null;
  perUnit?: AmountsWire | null;
}

export interface CatalogueWireAddOn {
  id: string;
  name: string;
  kind: string;
  billing: string;
  minimumPlan: string | null;
  /** live = on sale now; soon / after_launch = not on sale yet. */
  launchState: string;
  perPlan: Record<string, CatalogueWireAddOnOnPlan>;
}

export interface PublicCatalogue {
  version: number;
  decidedOn: string | null;
  /** `code` (the price book in code) or `record` (an approved version). */
  source: string;
  effectiveAt: string | null;
  currencies: string[];
  locales: string[];
  plans: CatalogueWirePlan[];
  addOns: CatalogueWireAddOn[];
  packs: {
    id: string;
    meter: string;
    units: number;
    billing: string;
    prices: AmountsWire | null;
  }[];
  usage: {
    key: string;
    unit: string;
    per: number;
    allowance: string | null;
    overage: AmountsWire | null;
  }[];
  trial: {
    days: number;
    plan: string;
    cardNeeded: boolean;
    messagesHeld: boolean;
    athletesHardStop: number | null;
    allowances: Record<string, number>;
  };
  foundingOffers: {
    key: string;
    plan: string;
    monthly: AmountsWire | null;
    list: AmountsWire | null;
    /** Months free from the start date (`foundingOffer.freeMonths`). */
    lockMonths: number;
    /** Places (`foundingOffer.places`). */
    maxGrants: number;
    /** Days of notice before the first charge (`foundingOffer.noticeDays`). */
    noticeDays: number;
    /** True when nothing is charged during the offer's months. */
    free: boolean;
    /** Only a number the founding count returned; null = show none. */
    placesLeft: number | null;
  }[];
  /**
   * ACA-2135: the sign-up policy in force. `inviteOnly` (the Ops setting `signup.inviteOnly`, off by
   * default): while true, every "Start free trial" call to action reads "Book a demo". Absent from
   * an older backend: treat as false.
   */
  signup?: { inviteOnly: boolean };
  cacheControl: string;
}

export type WebsiteStatus = "live" | "beta_invite" | "coming";

export interface PublicStatus {
  key: string;
  kind: "page" | "topic";
  status: WebsiteStatus;
  note: Partial<Record<WebsiteLocale, string>>;
}

/**
 * The platform's internal Privacy Lead (owner decision 17 (C), ACA-2014): a role's name and a role
 * address an operator set, shown where a Data Protection Officer's contact would be. Never a
 * person's own details; nothing is shown while none is set.
 */
export interface PublicPrivacyLeadContact {
  name: string;
  email: string;
}

export interface PublicProvider {
  key: string;
  name: string;
  wording: Record<WebsiteLocale, string>;
  /** The product's own status (locked). */
  status: "live" | "coming";
  subprocessor: boolean;
  processingLocation: string | null;
  purpose: Partial<Record<WebsiteLocale, string>>;
}
export interface PublicProviderGroup {
  group: string;
  providers: PublicProvider[];
}

// --- status chips and providers ------------------------------------------------------------------

export interface WebsiteStatusChip {
  key: string;
  label: string;
  kind: "page" | "topic";
  status: WebsiteStatus;
  notes: Partial<Record<WebsiteLocale, string>>;
  /** `coming` when the product code says it is not built: the chip cannot be set higher. */
  codeCeiling: "coming" | null;
  changedBy: string | null;
  changedAt: string;
  reason: string | null;
}

export interface WebsiteProvider {
  key: string;
  name: string;
  group: string;
  productStatus: "live" | "coming";
  /** `integrations:<id>` or `declared in code`. */
  statusSource: string;
  ownerRule: "live" | "coming" | "never_shown" | null;
  /** The code's status differs from the owner's rule (the code wins). */
  disagreesWithOwner: boolean;
  showOnSite: boolean;
  wording: Partial<Record<WebsiteLocale, string>>;
  /** The effective flag: locked where `subprocessorLock` is set. */
  subprocessor: boolean;
  /** `never` (the self-hosted tools) or `from_code` (a managed account the code proves: Unifonic, Twilio). */
  subprocessorLock: "never" | "from_code" | null;
  subprocessorEvidence: string | null;
  processingLocation: string | null;
  /**
   * Where the location was read (ACA-1088): the provider's pages, the day they were read, the region
   * choice and what is left to check in our account. Null once an operator writes their own location; absent from older servers.
   */
  locationSource?: {
    sources: string[];
    readOn: string;
    regionChoice: string | null;
    followUp: string | null;
  } | null;
  purpose: Partial<Record<WebsiteLocale, string>>;
  changedBy: string | null;
  changedAt: string | null;
}

export interface WebsiteProviderInput {
  showOnSite?: boolean;
  wording?: Partial<Record<WebsiteLocale, string>>;
  subprocessor?: boolean;
  processingLocation?: string | null;
  purpose?: Partial<Record<WebsiteLocale, string>>;
}

// --- the versioned price catalogue ---------------------------------------------------------------

export type CatalogueVersionState = "draft" | "submitted" | "rejected" | "approved" | "scheduled";

export interface CatalogueVersion {
  version: number;
  state: CatalogueVersionState;
  /** scheduled · current · superseded come from the clock. */
  shownState: CatalogueVersionState | "current" | "superseded";
  basedOn: number | null;
  note: string | null;
  effectiveAt: string | null;
  rejectionReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  scheduledBy: string | null;
  scheduledAt: string | null;
  canApprove: boolean;
}

export interface CatalogueOverview {
  /** `billing.catalogue.fromRecord`: off = the code price book is read everywhere. */
  flagOn: boolean;
  inForce: { source: "code" | "record"; version: number; effectiveAt: string | null };
  codeVersion: number;
  /** False until an operator imports version 1. */
  imported: boolean;
  currentVersion: number | null;
  versions: CatalogueVersion[];
  /** Prices change at 00:00 on the 1st of a month in this zone (Asia/Dubai). */
  timeZone: string;
  minNoticeDays: number;
  /** The earliest effective date the editor may offer. */
  earliestEffectiveAt: string;
  subscribersKeep: string[];
  canEdit: boolean;
}

export interface WebsitePlaceholderPreview {
  offerKey: string;
  locale: string;
  currency: string;
  /** A placeholder with no value is absent: the sentence holding it is dropped on the site. */
  values: Record<string, string>;
  placesLeft: number | null;
  source: string;
  version: number;
}

export interface CatalogueCheck {
  key: "complete" | "governance" | "charged" | "stripe" | "effective_date" | "second_operator";
  label: string;
  ok: boolean;
  /** Waiting (no date yet, not approved yet, or the catalogue does not parse): blocks publish. */
  pending: boolean;
  problems: string[];
}

export interface CatalogueVersionChecks {
  version: number;
  /** The six publish checks, in board order. */
  checks: CatalogueCheck[];
  canPublish: boolean;
  effectiveAt: string | null;
  /** What current subscribers keep when a version takes effect. */
  subscribersKeep: string[];
}

export interface CatalogueVersionDetail {
  version: CatalogueVersion;
  /** The whole catalogue: plans, addOns, packs, meters, trial, foundingOffers. */
  content: unknown;
  problems: string[];
}

export interface CatalogueKeyChange {
  key: string;
  before: unknown;
  after: unknown;
}

export interface CatalogueStripeDryRun {
  dryRun: true;
  version: number;
  comparedWith: number | null;
  comparedWithSource: "record" | "code" | null;
  total: number;
  unchanged: number;
  create: number;
  meters: number;
  items: {
    lookupKey: string;
    object: string;
    currency: string | null;
    interval: string | null;
    unitAmountMinor: number | null;
    action: "create" | "reuse";
    previousAmountMinor: number | null;
  }[];
}

export interface WebsiteApi {
  // promotions (operator)
  websitePromotions(q?: WebsitePromotionQuery): Promise<{
    promotions: WebsitePromotion[];
    clashes: { winnerId: string; loserIds: string[] }[];
    canEdit: boolean;
  }>;
  websitePromotion(id: string): Promise<WebsitePromotion>;
  websitePromotionHistory(id: string): Promise<{ key: string; changes: WebsiteChange[] }>;
  /** What `{price}` `{months}` `{placesLeft}` … resolve to right now (the editor's live preview). */
  websitePlaceholders(q?: {
    offerKey?: string;
    locale?: WebsiteLocale;
    currency?: PromotionCurrency;
  }): Promise<WebsitePlaceholderPreview>;
  createWebsitePromotion(
    input: WebsitePromotionInput & { idempotencyKey: string; key: string },
  ): Promise<WebsitePromotion>;
  /** Editing a live promotion makes (or reuses) a draft revision: `newRevision`. */
  updateWebsitePromotion(
    input: WebsitePromotionInput & { idempotencyKey: string; id: string },
  ): Promise<{ promotion: WebsitePromotion; newRevision: boolean }>;
  submitWebsitePromotion(input: { idempotencyKey: string; id: string }): Promise<WebsitePromotion>;
  /** A different operator than the submitter; fresh second factor; reason 10–500. */
  approveWebsitePromotion(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
  }): Promise<WebsitePromotion>;
  rejectWebsitePromotion(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
  }): Promise<WebsitePromotion>;
  pauseWebsitePromotion(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
  }): Promise<WebsitePromotion>;
  resumeWebsitePromotion(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
  }): Promise<WebsitePromotion>;
  endWebsitePromotion(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
  }): Promise<WebsitePromotion>;
  // status chips (operator)
  websiteStatuses(): Promise<{ statuses: WebsiteStatusChip[]; canEdit: boolean }>;
  setWebsiteStatus(input: {
    idempotencyKey: string;
    key: string;
    status: WebsiteStatus;
    notes?: Partial<Record<WebsiteLocale, string>>;
    reason: string;
  }): Promise<WebsiteStatusChip>;
  websiteStatusHistory(q?: {
    key?: string;
  }): Promise<{ changes: (WebsiteChange & { key: string })[] }>;
  // providers (operator)
  websiteProviders(): Promise<{
    groups: string[];
    providers: WebsiteProvider[];
    disagreements: { key: string; code: "live" | "coming"; owner: string }[];
    canEdit: boolean;
  }>;
  setWebsiteProvider(
    input: WebsiteProviderInput & { idempotencyKey: string; key: string; reason: string },
  ): Promise<WebsiteProvider>;
  websiteProviderHistory(q?: {
    key?: string;
  }): Promise<{ changes: (WebsiteChange & { key: string })[] }>;
  // price catalogue (operator)
  websiteCatalogue(): Promise<CatalogueOverview>;
  websiteCatalogueVersion(version: number): Promise<CatalogueVersionDetail>;
  importWebsiteCatalogue(input: {
    idempotencyKey: string;
    note?: string;
  }): Promise<CatalogueVersion>;
  createWebsiteCatalogueVersion(input: {
    idempotencyKey: string;
    basedOn?: number;
    note?: string;
  }): Promise<CatalogueVersion>;
  /** Send `set` (existing keys by dotted path) or `content` (the whole catalogue), and / or `note`. */
  updateWebsiteCatalogueVersion(input: {
    idempotencyKey: string;
    version: number;
    note?: string | null;
    content?: unknown;
    set?: Record<string, unknown>;
  }): Promise<{ version: CatalogueVersion; changedKeys: string[]; problems: string[] }>;
  websiteCatalogueDiff(input: { version: number; against?: number }): Promise<{
    version: number;
    against: { version: number; source: "record" | "code" };
    changes: CatalogueKeyChange[];
  }>;
  /** The six publish checks; send `effectiveAt` to judge a date before choosing it. */
  websiteCatalogueChecks(input: {
    version: number;
    effectiveAt?: string;
  }): Promise<CatalogueVersionChecks>;
  websiteCatalogueValidate(
    version: number,
  ): Promise<{ version: number; ok: boolean; problems: string[] }>;
  /** A report only: nothing calls Stripe. */
  websiteCatalogueStripeDryRun(version: number): Promise<CatalogueStripeDryRun>;
  submitWebsiteCatalogueVersion(input: {
    idempotencyKey: string;
    version: number;
  }): Promise<CatalogueVersion>;
  approveWebsiteCatalogueVersion(input: {
    idempotencyKey: string;
    version: number;
    reason: string;
  }): Promise<CatalogueVersion>;
  rejectWebsiteCatalogueVersion(input: {
    idempotencyKey: string;
    version: number;
    reason: string;
  }): Promise<CatalogueVersion>;
  scheduleWebsiteCatalogueVersion(input: {
    idempotencyKey: string;
    version: number;
    effectiveAt: string;
    reason: string;
  }): Promise<CatalogueVersion>;
  cancelWebsiteCatalogueSchedule(input: {
    idempotencyKey: string;
    version: number;
    reason: string;
  }): Promise<CatalogueVersion>;
  websiteCatalogueHistory(q?: { version?: number }): Promise<{ changes: WebsiteChange[] }>;
  // public reads (no sign-in)
  publicWebsitePromotions(q: {
    path: string;
    locale?: WebsiteLocale;
    currency?: PromotionCurrency;
  }): Promise<PublicPromotions>;
  publicWebsiteCatalogue(): Promise<PublicCatalogue>;
  publicWebsiteStatuses(): Promise<{ statuses: PublicStatus[]; cacheControl: string }>;
  publicWebsiteProviders(): Promise<{ groups: PublicProviderGroup[]; cacheControl: string }>;
  /** The platform's Privacy Lead contact (ACA-2014); null while none is set. */
  publicWebsitePrivacyLead(): Promise<{
    contact: PublicPrivacyLeadContact | null;
    cacheControl: string;
  }>;
}
