// ─────────────────────── academy website, document v2 (plan sites-builder-2026-11-12) ───────────────────────
//
// The v2 site document adds stable ids, hide / spacing per section, an announcement bar, a header
// and footer of their own, the site-only design, and the "from your academy" sections whose
// content is read live (programmes, schedule, trials, fees, branches). Still typed fields in
// allow-listed sections: never HTML, script, CSS or an embed.
//
// A v1 document is upgraded at read time (`upgradeSite`, pure); stored rows are never rewritten.
// Two checks: `siteSafetyProblems` on every save (nothing unsafe is ever stored, half-typed work
// is fine) and `siteV2Problems` before publish (complete). `publicSiteView` is the only shape that
// leaves the API: the academy's choices of internal records (team, plan, branch, staff ids), who
// is in a picture and who recorded a review's permission are removed.
//
// Sites revamp (content contract, 14 Nov 2026): pictures (a photo hero, a text section's image, a
// `gallery`), reviews (`quotes`, authored, each with the guardian's permission recorded) and
// `coaches` (live: the staff member's own "show me on the website" answer decides).
//
// Wave 3f (15 Nov 2026, site-blocks.ts): the link blocks `video`, `download`, `map`, `social`
// (links only, their pictures copied by marketing), `openday`, `partners`, `form` (a public form
// placed as a section) and `app` (get the app), plus the document's `appBanner` switches.

import {
  SITE_EVENT_KINDS,
  SITE_LIMITS,
  CLASSIC_SITE_LOCALES,
  emptySite,
  SITE_LOCALES,
  isSiteEventTime,
  isSitePictogram,
  type SiteDocument,
  type SiteEventItem,
  type SiteFeatureItem,
  type SiteLink,
  type SiteLocale,
  type SiteSeo,
  type SiteText,
} from "./site";
import { googleVerificationProblem } from "./site-google-verification";
import { siteLimitAtLeast } from "./site-locales";
import type { SiteMarks } from "./site-marks";
import type { PublicPolicies, SiteTerms, SiteWordsPayload } from "./site-words";
import {
  SITE_IMAGE_PEOPLE,
  isSiteImageKey,
  type PublicSiteImage,
  type SiteImage,
} from "./site-image";
import {
  SITE_TYPE_PAIRINGS,
  embedLinkProblem,
  isSiteTypePairing,
  parseVideoLink,
  type SiteTypePairing,
} from "./site-extras";
import {
  SITE_APP_PLACES,
  SITE_BLOCK_LIMITS,
  SITE_PARTNER_GROUPS,
  isSiteDay,
  isSiteDownloadKey,
  isSiteDownloadName,
  mapService,
  socialService,
  type PublicDownloadSection,
  type PublicFormSection,
  type PublicMapSection,
  type PublicOpenDaySection,
  type PublicPartnersSection,
  type PublicPartnerItem,
  type PublicSiteApp,
  type PublicSiteDownload,
  type PublicSocialSection,
  type PublicVideoSection,
  type SiteAppBanner,
  type SiteAppSection,
  siteAppSectionOn,
  SITE_APP_SECTION_SWITCHES,
  type SiteDownloadFile,
  type SiteDownloadLookup,
  type SiteDownloadSection,
  type SiteFormSection,
  type SiteMapSection,
  type SiteOpenDaySection,
  type SitePartnersSection,
  type SiteSocialSection,
  type SiteVideoSection,
} from "./site-blocks";
import { SITE_FORM_KINDS } from "./site-forms";
import { SITE_NEWS_SHOW, type SiteNewsSection } from "./site-news";
import {
  siteResultsProblems,
  type PublicResultsSection,
  type SiteLiveLatest,
  type SiteLiveResults,
  type SiteResultsSection,
} from "./site-results";

// --- types ----------------------------------------------------------------------------------

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteSpacing = "compact" | "regular" | "roomy";
export type SitePreset = "bold" | "clean" | "night";
export type SiteHeroBackground = "brand" | "pattern" | "plain" | "photo";
export type SiteHeroLayout = "start" | "center" | "split";
export type SiteTone = "plain" | "dark" | "brand";
export type SiteWeekStart = "sat" | "sun" | "mon";
/** Which side of a text section its picture sits on (logical: start = left in English). */
export type SiteImageSide = "start" | "end";

/** The site-only look (brand colours, logo and name are the academy's branding, never here). */
export interface SiteDesign {
  preset: SitePreset;
  /** Light or dark: follow the visitor (`system`), or always one. */
  mode: "system" | "light" | "dark";
  /**
   * The heading and text faces (canvas EditorTypeInvoice "Type pairings"); none = the preset's
   * own (`defaultTypePairing`: Bold → sport, Clean and Night → clean).
   */
  type?: SiteTypePairing;
  /**
   * Whether a visitor may switch the site between light and dark (canvas SiteThemeSwitch: the
   * System / Light / Dark control in the footer and the phone menu). Absent = on. It only shows
   * while `mode` is `system`; a fixed mode never has the control.
   */
  visitorThemeSwitch?: boolean;
}

/** Whether the visitor's light / dark control is on for a design (absent = on; pure). */
export const visitorThemeSwitchOn = (d: Pick<SiteDesign, "visitorThemeSwitch">): boolean =>
  d.visitorThemeSwitch !== false;

export interface SiteAnnouncement {
  text: SiteText;
  link: SiteLink | null;
  hidden?: boolean;
  /**
   * When the bar starts and stops showing: ISO instants in UTC (`2026-11-16T05:00:00.000Z` is
   * Mon 16 Nov, 09:00 Dubai time). The editor shows and takes them in Dubai time (UTC+4, no
   * summer time). Empty = no start (shows now) / no end (until taken off).
   */
  startsAt?: string | null;
  endsAt?: string | null;
  /**
   * An offer of the fees section the link points at (`sibling` or `dsc_…`, one of that section's
   * `offers`). The link opens Fees and offers at that offer; once the offer ends it opens the
   * section alone. Internal: the public sees `PublicSiteAnnouncement.offer`, a per-site key.
   */
  offerRef?: string | null;
}

/** Where an announcement bar stands against a clock (canvas EditorAnnouncementBar). */
export type SiteAnnouncementState = "scheduled" | "live" | "ended";

/** Dubai's offset from UTC (no summer time); the editor's dates are shown in it. */
export const SITE_DUBAI_OFFSET_HOURS = 4;

/**
 * Scheduled (starts later), live, or ended (its end has passed). An unreadable date counts as not
 * set. `now` is an instant (ms, ISO string or Date). Pure.
 */
export function announcementState(
  a: Pick<SiteAnnouncement, "startsAt" | "endsAt">,
  now: number | string | Date = Date.now(),
): SiteAnnouncementState {
  const t = now instanceof Date ? now.getTime() : typeof now === "string" ? Date.parse(now) : now;
  const at = (v: string | null | undefined) => {
    if (typeof v !== "string") return null;
    const n = Date.parse(v);
    return Number.isNaN(n) ? null : n;
  };
  const start = at(a.startsAt);
  const end = at(a.endsAt);
  if (start !== null && t < start) return "scheduled";
  if (end !== null && t >= end) return "ended";
  return "live";
}

/** Where an open day banner stands: it shows from `showFrom` and until `showUntil` or its day ends. */
export type SiteOpenDayState = "scheduled" | "live" | "ended";

const instantMs = (v: unknown): number | null => {
  if (typeof v !== "string") return null;
  const n = Date.parse(v);
  return Number.isNaN(n) ? null : n;
};

/** The instant a Dubai calendar day `YYYY-MM-DD` plus `HH:MM` starts (ms), or null. */
export function dubaiInstant(day: string, time = "00:00"): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!d || !t) return null;
  const ms = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  return ms - SITE_DUBAI_OFFSET_HOURS * 3_600_000;
}

/**
 * Scheduled (it shows from `showFrom`, which is later), live, or ended: past `showUntil`, or with
 * none, once its day is over in Dubai time. Pure; an unreadable date counts as not set.
 */
export function openDayState(
  s: Pick<SiteOpenDaySection, "date" | "showFrom" | "showUntil">,
  now: number | string | Date = Date.now(),
): SiteOpenDayState {
  const t = now instanceof Date ? now.getTime() : typeof now === "string" ? Date.parse(now) : now;
  const from = instantMs(s.showFrom);
  const until = instantMs(s.showUntil);
  const dayEnd = isSiteDay(s.date) ? dubaiInstant(s.date, "00:00") : null;
  const end = until ?? (dayEnd === null ? null : dayEnd + 86_400_000);
  if (from !== null && t < from) return "scheduled";
  if (end !== null && t >= end) return "ended";
  return "live";
}

/** The Dubai day (`YYYY-MM-DD`) an instant falls on (pure). */
export function dubaiDay(now: number | string | Date = Date.now()): string {
  const t = now instanceof Date ? now.getTime() : typeof now === "string" ? Date.parse(now) : now;
  return new Date(t + SITE_DUBAI_OFFSET_HOURS * 3_600_000).toISOString().slice(0, 10);
}

/** The announcement as a visitor gets it: dates for the page to re-check, a live offer's key. */
export interface PublicSiteAnnouncement {
  text: SiteText;
  link: SiteLink | null;
  startsAt: string | null;
  endsAt: string | null;
  /**
   * The key (`SiteLiveItem.key`) of the offer in this site's fees section the link points at,
   * only while that offer is on the site now; absent otherwise (the link then opens the section).
   */
  offer?: string;
}

/**
 * One record the academy chose to show in a live section, with the words the public sees. Nothing
 * is public until chosen, one by one: there is no "all". The internal name of the record (a team,
 * plan, branch or session title, written for staff) is never sent; `label` is. `ref` is internal
 * and never leaves the API (`publicSiteView`); the public sees an opaque per-site key instead.
 */
export interface SiteChoice {
  /**
   * `tea_…` (programmes, schedule), `evt_…` (trials), `pln_…` (fees), `scp_…` (branches),
   * `stf_…` (coaches: the staff member). A fees section's `offers`: `sibling` or `dsc_…`; its
   * `camps`: `prd_…`.
   */
  ref: string;
  /** The public name, per language (coaches: the name the public sees, by default a first name). */
  label: SiteText;
  /** Programmes and fees: the academy's own line. Coaches: the role line ("Head football coach"). */
  description?: SiteText;
  /** Trials: where, in the academy's words. */
  place?: SiteText;
  /** Branches: the public address, in the academy's words. */
  address?: SiteText;
}

/** The fields every section has (exported for the section kinds kept in their own files). */
export interface SiteSectionBase {
  /** Stable within the document: `[a-z0-9_-]`, 2–24 characters. */
  id: string;
  hidden?: boolean;
  spacing?: SiteSpacing;
  /** An in-page anchor (`/#programmes`): lowercase words and hyphens. */
  anchor?: string | null;
}

type SectionBase = SiteSectionBase;

interface HeroFields extends SectionBase {
  kind: "hero";
  eyebrow?: SiteText;
  title: SiteText;
  subtitle?: SiteText;
  /** "photo" draws `image` (required to publish with it). */
  background?: SiteHeroBackground;
  layout?: SiteHeroLayout;
  cta?: SiteLink | null;
  secondary?: SiteLink | null;
}

export interface SiteHeroSectionV2 extends HeroFields {
  /** The picture of a "photo" background. */
  image?: SiteImage | null;
}

interface TextFields extends SectionBase {
  kind: "text";
  title?: SiteText;
  body: SiteText;
  /** Where the picture sits (default start). */
  imageSide?: SiteImageSide;
}

export interface SiteTextSectionV2 extends TextFields {
  image?: SiteImage | null;
}

/** Pictures the academy chose (new kind `gallery`): at most `SITE_V2_LIMITS.galleryItems`. */
export interface SiteGallerySection extends SectionBase {
  kind: "gallery";
  title?: SiteText;
  intro?: SiteText;
  items: SiteImage[];
}

/** Who confirmed the guardian's permission to show a review, and when (never public). */
export interface SiteQuotePermission {
  /** The member who confirmed it (`usr_…`). */
  recordedBy: string;
  /** ISO instant. */
  recordedAt: string;
}

/** A review: the words and a role, never a name. */
export interface SiteQuoteItem {
  quote: SiteText;
  /** "Parent of a U10 swimmer": a role, never a name. */
  role: SiteText;
  /**
   * Optional on the wire so a half-typed review still saves (the editor saves as it goes); the
   * publish check refuses a review without it and the public view never carries one without it.
   */
  permission?: SiteQuotePermission | null;
}

/** Reviews (new kind `quotes`, authored): at most `SITE_V2_LIMITS.quoteItems`. */
export interface SiteQuotesSection extends SectionBase {
  kind: "quotes";
  title?: SiteText;
  items: SiteQuoteItem[];
}

export interface SiteFeaturesSectionV2 extends SectionBase {
  kind: "features";
  title?: SiteText;
  intro?: SiteText;
  items: SiteFeatureItem[];
  tone?: SiteTone;
}

export interface SiteNumberItem {
  /** What the academy states ("1:10", "2", "300+"): its own words, never a live count. */
  value: SiteText;
  label: SiteText;
}

export interface SiteNumbersSection extends SectionBase {
  kind: "numbers";
  items: SiteNumberItem[];
}

export interface SiteFaqItem {
  question: SiteText;
  answer: SiteText;
}

export interface SiteFaqSection extends SectionBase {
  kind: "faq";
  title?: SiteText;
  items: SiteFaqItem[];
}

export interface SiteCtaSectionV2 extends SectionBase {
  kind: "cta";
  title: SiteText;
  body?: SiteText;
  link: SiteLink;
  secondary?: SiteLink | null;
  tone?: SiteTone;
}

/** v1's contact section (`SiteContactSection`) with the common section fields. */
export interface SiteContactSectionV2 extends SectionBase {
  kind: "contact";
  title?: SiteText;
  email?: string | null;
  phone?: string | null;
  address?: SiteText;
  city?: SiteText;
  region?: SiteText;
  postalCode?: string | null;
  country?: string | null;
  social?: string[];
}

/** v1's typed events section (`SiteEventsSection`) with the common section fields. */
export interface SiteEventsSectionV2 extends SectionBase {
  kind: "events";
  title?: SiteText;
  items: SiteEventItem[];
}

/** A programmes section as the public sees it (the academy's choice of teams removed). */
export interface PublicProgrammesSection extends SectionBase {
  kind: "programmes";
  title?: SiteText;
  intro?: SiteText;
  /** Show each programme's fee (the saver must be allowed to read plans). */
  showFee?: boolean;
  /** Where "Register" goes (a page, https://); none = no button. */
  register?: SiteLink | null;
}

export interface SiteProgrammesSection extends PublicProgrammesSection {
  items: SiteChoice[];
}

export interface PublicScheduleSection extends SectionBase {
  kind: "schedule";
  title?: SiteText;
  weekStart?: SiteWeekStart;
}

export interface SiteScheduleSection extends PublicScheduleSection {
  items: SiteChoice[];
}

export interface PublicTrialsSection extends SectionBase {
  kind: "trials";
  title?: SiteText;
  /** Where "Book a place" goes (a page, https://); none = no button. */
  booking?: SiteLink | null;
}

export interface SiteTrialsSection extends PublicTrialsSection {
  items: SiteChoice[];
}

export interface PublicFeesSection extends SectionBase {
  kind: "fees";
  title?: SiteText;
  /** The academy's own note ("Prices exclude VAT"). */
  note?: SiteText;
  /**
   * The academy's own words about its offers (canvas SiteOffers: "Offers don't combine. We apply
   * the best one to your invoice."), shown under the offers' title. A claim about the academy's
   * business, so it is the academy's text and the site never writes one (≤ `SITE_V2_LIMITS.offersNote`).
   */
  offersNote?: SiteText;
}

export interface SiteFeesSection extends PublicFeesSection {
  items: SiteChoice[];
  /**
   * The offers shown under the plans (canvas EditorSectionFees): the academy's sibling rule
   * (`sibling`) and discounts of its Finance records (`dsc_…`), each with the words the academy
   * typed. Only staff who may change fees choose them. Never a code, never a family's price.
   */
  offers?: SiteChoice[];
  /**
   * Camps whose price an offer can name ("AED 540 instead of AED 600"): products of kind camp
   * (`prd_…`), with the camp's public name. Chosen with the offers, by the same staff.
   */
  camps?: SiteChoice[];
}

export interface PublicBranchesSection extends SectionBase {
  kind: "branches";
  title?: SiteText;
}

export interface SiteBranchesSection extends PublicBranchesSection {
  items: SiteChoice[];
}

/** Coaches as the public sees the section (the academy's choice of staff removed). */
export interface PublicCoachesSection extends SectionBase {
  kind: "coaches";
  title?: SiteText;
  intro?: SiteText;
}

/**
 * Coaches (new kind `coaches`, live): each choice is a staff member (`stf_…`) with the name and
 * role line the public sees. A coach appears only while their own "Show me on the academy
 * website" answer is yes (`/sites/data` decides, never the document).
 */
export interface SiteCoachesSection extends PublicCoachesSection {
  items: SiteChoice[];
}

export type SiteSectionV2 =
  | SiteHeroSectionV2
  | SiteTextSectionV2
  | SiteFeaturesSectionV2
  | SiteNumbersSection
  | SiteFaqSection
  | SiteCtaSectionV2
  | SiteContactSectionV2
  | SiteEventsSectionV2
  | SiteGallerySection
  | SiteQuotesSection
  | SiteProgrammesSection
  | SiteScheduleSection
  | SiteTrialsSection
  | SiteFeesSection
  | SiteBranchesSection
  | SiteCoachesSection
  | SiteNewsSection
  | SiteResultsSection
  | SiteVideoSection
  | SiteDownloadSection
  | SiteMapSection
  | SiteSocialSection
  | SiteOpenDaySection
  | SitePartnersSection
  | SiteFormSection
  | SiteAppSection;

export type SiteSectionKindV2 = SiteSectionV2["kind"];
export const SITE_V2_SECTION_KINDS = [
  "hero",
  "text",
  "features",
  "numbers",
  "faq",
  "cta",
  "contact",
  "events",
  "gallery",
  "quotes",
  "programmes",
  "schedule",
  "trials",
  "fees",
  "branches",
  "coaches",
  "news",
  "results",
  "video",
  "download",
  "map",
  "social",
  "openday",
  "partners",
  "form",
  "app",
] as const satisfies readonly SiteSectionKindV2[];

/** The sections whose content is read from the academy's records at render time. */
export type SiteLiveKind = "programmes" | "schedule" | "trials" | "fees" | "branches" | "coaches";
export const SITE_LIVE_KINDS = [
  "programmes",
  "schedule",
  "trials",
  "fees",
  "branches",
  "coaches",
] as const satisfies readonly SiteLiveKind[];

export interface SitePageV2 {
  id: string;
  path: string;
  title: SiteText;
  hidden?: boolean;
  sections: SiteSectionV2[];
  seo?: SiteSeo;
}

/**
 * The generated pages (open decision G, canvas EditorSettings "Generated pages"): pages the site
 * makes by itself from what the academy publishes. Per kind, on or off; a missing key (or the
 * whole block missing, as on every document saved before it) takes `SITE_GENERATED_DEFAULTS`.
 *
 *   branch       a page per place of a published branches section   `/branches/<key>`
 *   programme    a page per item of a published programmes section  `/programmes/<key>`
 *   timetable    the week of every published timetable section      `/timetable`
 *   branches     every published branch on one page                 `/branches`
 *   programmes   every published programme on one page              `/programmes`
 *   events       the published camps and events                     `/events`
 *
 * A page the academy wrote at the same path always wins; an off kind matches nothing.
 */
export type SiteGeneratedKind =
  | "branch"
  | "programme"
  | "timetable"
  | "branches"
  | "programmes"
  | "events";
export const SITE_GENERATED_KINDS = [
  "branch",
  "programme",
  "timetable",
  "branches",
  "programmes",
  "events",
] as const satisfies readonly SiteGeneratedKind[];

export interface SiteGenerated {
  branch?: boolean;
  programme?: boolean;
  timetable?: boolean;
  branches?: boolean;
  programmes?: boolean;
  events?: boolean;
}

/** What a kind is when the document does not say: the board's defaults (events off). */
export const SITE_GENERATED_DEFAULTS: Readonly<Record<SiteGeneratedKind, boolean>> = {
  branch: true,
  programme: true,
  timetable: true,
  branches: true,
  programmes: true,
  events: false,
};

/** Whether a generated kind is on for this document (public or stored). */
export const siteGeneratedOn = (
  doc: { generated?: SiteGenerated | null } | null | undefined,
  kind: SiteGeneratedKind,
): boolean => {
  const v = doc?.generated?.[kind];
  return typeof v === "boolean" ? v : SITE_GENERATED_DEFAULTS[kind];
};

export interface SiteDocumentV2 {
  schema: 2;
  defaultLocale: SiteLocale;
  /** The languages the site is published in; includes `defaultLocale`. */
  locales: SiteLocale[];
  design: SiteDesign;
  announcement: SiteAnnouncement | null;
  header: { links: SiteLink[]; button: SiteLink | null };
  footer: { links: SiteLink[]; tagline?: SiteText };
  pages: SitePageV2[];
  seo: SiteSeo;
  /** Which generated pages the site makes (absent: `SITE_GENERATED_DEFAULTS`). */
  generated?: SiteGenerated;
  /** Where the site offers the app (canvas EditorApp); absent or a missing switch = on. */
  appBanner?: SiteAppBanner;
  /**
   * The Beta languages (`SITE_LOCALE_INFO[l].beta`) the academy has confirmed once as "not yet read
   * by a native reader" before turning them on. Never public (not in the public projection).
   */
  betaConfirmed?: SiteLocale[];
}

export const SITE_V2_LIMITS = {
  ...SITE_LIMITS,
  numberItems: 4,
  numberValue: 12,
  faqItems: 20,
  eyebrow: 80,
  announcement: 120,
  /** The announcement link's words (canvas EditorAnnouncementBar: "13 / 30"). */
  announcementLink: 30,
  choices: 24,
  /** The academy's words about its offers (a fees section's `offersNote`). */
  offersNote: 300,
  /** Offers and camps chosen in one fees section (canvas EditorSectionFees "up to 6"). */
  offers: 6,
  camps: 6,
  /** The whole document as JSON, in bytes (UTF-8). */
  documentBytes: 256 * 1024,
  id: 24,
  galleryItems: 24,
  quoteItems: 12,
  quote: 400,
  quoteRole: 80,
  /** A picture's description, per language (canvas: 120, lead decision A4). */
  imageAlt: 120,
  /** Athletes tagged in one picture. */
  imageAthletes: 40,
} as const;

// --- the public live payload (GET /sites/data) -----------------------------------------------

/** Spelled out: Encore's schema parser reads wire types. */
export type SiteAvailability = "open" | "few" | "full";
export type SiteCadence = "monthly" | "termly" | "annual";

/**
 * Groups smaller than this are never shown (no schedule, no availability): with a handful of
 * places, "Full" → "Places available" says which child left.
 */
export const SITE_GROUP_FLOOR = 6;

/** A wall-clock weekly slot: 0 = Sunday … 6 = Saturday; times `HH:mm` in the academy's zone. */
export interface SiteWeeklySlot {
  weekday: number;
  start: string;
  end: string;
}

export interface SitePrice {
  /** Integer minor units, never a float. */
  amountMinor: number;
  /** ISO 4217, uppercase. */
  currency: string;
}

/** The fee of a programme or a plan: a price per period. */
export interface SiteLiveFee {
  amountMinor: number;
  currency: string;
  /** Null when the period isn't known. */
  cadence: SiteCadence | null;
}

/**
 * One chosen record in the public live payload. `key` is an opaque per-site key (works nowhere
 * else); the words are the academy's own from the published document; the rest are numbers,
 * times, prices and enums read from the owning service. Never a name, title or venue written in
 * tenancy, scheduling or commerce.
 */
export interface SiteLiveItem {
  key: string;
  label: SiteText;
  description: SiteText | null;
  place: SiteText | null;
  address: SiteText | null;
  /** Programmes; trials (from the trial's programme, when it has them). */
  minAge?: number | null;
  maxAge?: number | null;
  /** Programmes, schedule. */
  slots?: SiteWeeklySlot[];
  /** Programmes (when shown), fees (plans, camps). */
  fee?: SiteLiveFee | null;
  /** Fees' offers: the terms (an item of `SiteLiveSection.offers`). */
  offer?: SiteLiveOffer | null;
  /** Programmes: only for groups of at least `SITE_GROUP_FLOOR`. */
  availability?: SiteAvailability | null;
  /** Trials: venue wall-clock times `YYYY-MM-DDTHH:mm` in `timeZone`. */
  startsAt?: string;
  endsAt?: string;
  /** Trials: true = can be booked now (never a count). */
  bookable?: boolean;
  /** Branches, programmes, schedule, trials, coaches: sport keys from the registry. */
  sports?: string[];
  /**
   * Programmes, schedule, trials: the `key` of the branch this item runs at, as that branch's
   * item in this site's branches sections carries it (stable for one published version). Null
   * when the academy did not choose that branch for the site, or the item has no single branch.
   */
  branch?: string | null;
  /** Branches: rounded to 4 decimal places, or null. */
  location?: { lat: number; lng: number } | null;
  /**
   * Coaches: the approved official photo, served through `/sites/image` by its key; null = none
   * (the site draws the staff default character).
   */
  photo?: SiteLivePhoto | null;
  /**
   * Trials: the session's coach (canvas SiteTrialInstant "Your coach: Omar"), only while that
   * coach's own "Show me on the academy website" answer is yes; null otherwise. `key` is the
   * coach's public key (the same as their item in this site's coaches sections), the photo an
   * approved official photo served through `/sites/image` by its `stf_…` key.
   */
  coach?: SiteLiveCoach | null;
  /**
   * Programmes: the team's latest played match as a card line ("Latest: won 3 to 1 on 8 Nov",
   * canvas TeamWebsiteSwitches). Only while the team's Results switch is on, its scores show and it
   * is over 9; null otherwise. Structured, never words: the site says it in the visitor's language.
   */
  latest?: SiteLiveLatest | null;
}

/** A trial's coach in the live payload: the words the public sees and the official photo. */
export interface SiteLiveCoach {
  key: string;
  /** The coaches section's label for them, else their first name. */
  label: SiteText;
  /** The coaches section's role line ("Head football coach"), else null. */
  description: SiteText | null;
  photo: SiteLivePhoto | null;
}

/** A picture in the live payload: its key for `/sites/image` and its size (no layout shift). */
export interface SiteLivePhoto {
  key: string;
  width: number;
  height: number;
}

/** The three kinds of offer a fees section shows (canvas SiteOffers). */
export type SiteOfferType = "sibling" | "promotion" | "early_bird";
/** `ended`: past its last day, still shown as "Recently ended" for `SITE_OFFER_RECENT_DAYS`. */
export type SiteOfferState = "live" | "upcoming" | "ended";
/** How long an offer that has ended stays on the site as "Recently ended" (canvas SiteOffers). */
export const SITE_OFFER_RECENT_DAYS = 30;
/** What an offer applies to: every group, named programmes, camps, or other purchases. */
export type SiteOfferScope = "all" | "programmes" | "camps" | "other";

/** What an offer takes off: a share (basis points: 1000 = 10 %) or a fixed amount. */
export interface SiteOfferDiscount {
  kind: "percent" | "fixed";
  /** `percent`: basis points (0 to 10000). `fixed`: integer minor units. */
  value: number;
  /** `fixed`: ISO 4217, uppercase; null for a share. */
  currency: string | null;
}

/** A camp an offer names: its list price and the price with this offer alone (never a family's). */
export interface SiteOfferCamp {
  /** `SiteLiveItem.key` of the camp in this fees section's `camps`. */
  key: string;
  listMinor: number;
  afterMinor: number;
  currency: string;
}

/**
 * An offer as a public term (never a code, a redemption count or a family's price). The site
 * shows these numbers; it never works a discount out. Days are `YYYY-MM-DD` in the academy's zone
 * (`SiteLiveData.timeZone`); `endsOn` is the last day the offer is on.
 */
export interface SiteLiveOffer {
  type: SiteOfferType;
  state: SiteOfferState;
  /** `sibling`: the share off the second child and off each child after, in basis points. */
  siblings?: { secondChildBps: number; thirdPlusBps: number };
  /** `promotion` and `early_bird`. */
  discount?: SiteOfferDiscount;
  startsOn: string | null;
  endsOn: string | null;
  appliesTo: {
    scope: SiteOfferScope;
    /** `programmes`: the keys of the programmes shown on this site that the offer covers. */
    programmes: string[];
    /** `camps`: the camps of this section the offer covers, with their prices. */
    camps: SiteOfferCamp[];
  };
}

export interface SiteLiveSection {
  /** The section's id in the published document. */
  sectionId: string;
  kind: SiteLiveKind;
  items: SiteLiveItem[];
  /** Fees: the offers chosen and on the site today, in the academy's order; absent = none. */
  offers?: SiteLiveItem[];
  /** Fees: the chosen camps with their price, for the offers that name one; absent = none. */
  camps?: SiteLiveItem[];
}

/**
 * What a form section names, as per-site keys (canvas EditorSectionForm): the branch the form is
 * for and the programmes a family can pick, as the same items the page's own live sections carry.
 * Only what the academy chose and the site shows; absent branch = all branches, absent programmes
 * = every programme the site shows.
 */
export interface SiteLiveForm {
  /** The form section's id in the published document. */
  sectionId: string;
  branch?: SiteLiveItem | null;
  programmes?: SiteLiveItem[] | null;
}

export interface SiteLiveData {
  /** IANA zone the times are in. */
  timeZone: string;
  sections: SiteLiveSection[];
  /** Form sections that name a branch or programmes (site-blocks.ts `SiteFormSection`). */
  forms?: SiteLiveForm[];
  /** Fixtures and results, one entry per `results` section a visitor can see (site-results.ts). */
  results?: SiteLiveResults[];
  /** The platform's words with this academy's own over the fixed-list ones (site-words.ts). */
  words?: SiteWordsPayload;
  /** The trial and VAT words the academy chose, from its records (site-words.ts). */
  terms?: SiteTerms;
  /** The policies the academy has published (privacy, refunds, terms). */
  policies?: PublicPolicies;
  /**
   * The verification marks the server decided (site-marks.ts): Verified academy with its date and
   * Verified coach by coach key. Absent = none; a site never works a mark out.
   */
  marks?: SiteMarks;
}

// --- upgrade ----------------------------------------------------------------------------------

export const isSiteV2 = (
  d: SiteDocument | SiteDocumentV2 | null | undefined,
): d is SiteDocumentV2 => !!d && (d as { schema?: unknown }).schema === 2;

/** The languages a v1 page has a title in (= apps/sites/renderer `pageLocales`), default first. */
function v1Locales(doc: SiteDocument): SiteLocale[] {
  const seen = new Set<SiteLocale>([doc.defaultLocale]);
  for (const p of doc.pages ?? [])
    for (const l of CLASSIC_SITE_LOCALES) if (p.title?.[l]?.trim()) seen.add(l);
  return [...seen];
}

/**
 * A new academy's v2 site in any of the fifteen languages: one home page titled with the academy's
 * name, written in `locale` (a classic start is en, ar or ru only; this one is not).
 */
export function emptySiteV2(academyName: string, locale: SiteLocale = "en"): SiteDocumentV2 {
  const doc = upgradeSite(emptySite(academyName, "en"));
  if (locale === "en") return doc;
  const name: SiteText = { [locale]: academyName };
  const page = doc.pages[0]!;
  return {
    ...doc,
    defaultLocale: locale,
    locales: [locale],
    pages: [
      {
        ...page,
        title: name,
        sections: page.sections.map((s) => (s.kind === "hero" ? { ...s, title: name } : s)),
      },
      ...doc.pages.slice(1),
    ],
    seo: { ...doc.seo, title: name },
  };
}

/**
 * Any document as v2 (pure, total, deterministic). A v2 document is returned as is; a v1 one maps
 * one to one: menus become the header / footer links, pages and sections get positional ids, the
 * look is the "clean" preset following the visitor's light or dark setting, and nothing is
 * invented (no announcement, no header button, no tagline).
 */
export function upgradeSite(doc: SiteDocument | SiteDocumentV2): SiteDocumentV2 {
  if (isSiteV2(doc)) return doc;
  return {
    schema: 2,
    defaultLocale: doc.defaultLocale,
    locales: v1Locales(doc),
    design: { preset: "clean", mode: "system" },
    announcement: null,
    header: { links: doc.menus?.header ?? [], button: null },
    footer: { links: doc.menus?.footer ?? [] },
    pages: (doc.pages ?? []).map((p, i) => ({
      id: `p${i}`,
      path: p.path,
      title: p.title,
      ...(p.seo ? { seo: p.seo } : {}),
      sections: (p.sections ?? []).map((s, j) => ({ ...s, id: `p${i}s${j}` }) as SiteSectionV2),
    })),
    seo: doc.seo ?? {},
  };
}

// --- checks -----------------------------------------------------------------------------------

// = site.ts (kept in step by the tests there and here)
const PATH = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/;
const HTTPS = /^https:\/\/[^\s<>"']+$/;
const EXTERNAL = /^(https:\/\/[^\s<>"']+|mailto:[^\s<>"']+|tel:\+?[0-9 ()-]{3,20})$/i;
const ID = /^[a-z0-9_-]{2,24}$/;
const ANCHOR = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The record each live section chooses from, as the services spell their public ids. */
const REF: Record<SiteLiveKind, RegExp> = {
  programmes: /^tea_[A-Za-z0-9]{6,40}$/,
  schedule: /^tea_[A-Za-z0-9]{6,40}$/,
  trials: /^evt_[A-Za-z0-9]{6,40}$/,
  fees: /^pln_[A-Za-z0-9]{6,40}$/,
  branches: /^scp_[A-Za-z0-9]{6,40}$/,
  coaches: /^stf_[A-Za-z0-9]{6,40}$/,
};
/** What a fees section's offers and camps choose: the sibling rule, a discount, a camp product. */
const OFFER_REF = /^(?:sibling|dsc_[A-Za-z0-9]{6,40})$/;
const CAMP_REF = /^prd_[A-Za-z0-9]{6,40}$/;
export const isSiteOfferRef = (v: unknown): v is string =>
  typeof v === "string" && OFFER_REF.test(v);
export const isSiteCampRef = (v: unknown): v is string => typeof v === "string" && CAMP_REF.test(v);
/** An athlete tagged in a picture, and the member who recorded a review's permission. */
const ATHLETE = /^ath_[A-Za-z0-9]{6,40}$/;
const USER = /^usr_[A-Za-z0-9]{6,40}$/;
/** An ISO instant as `Date#toISOString` writes it (milliseconds optional). */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
/** A wall-clock time `HH:MM`, 24 hours. */
const SITE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A picture the academy uploaded (`img_…`); `stf_…` keys are coaches' photos, never in a document. */
const isDocumentImageKey = (k: unknown): k is string => isSiteImageKey(k) && k.startsWith("img_");

const unit = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
const isFocal = (f: unknown): f is { x: number; y: number } =>
  !!f && typeof f === "object" && unit((f as { x: unknown }).x) && unit((f as { y: unknown }).y);

/** A recorded permission is well formed: a member and a real instant. */
export const isQuotePermission = (p: unknown): p is SiteQuotePermission =>
  !!p &&
  typeof p === "object" &&
  typeof (p as SiteQuotePermission).recordedBy === "string" &&
  USER.test((p as SiteQuotePermission).recordedBy) &&
  typeof (p as SiteQuotePermission).recordedAt === "string" &&
  INSTANT.test((p as SiteQuotePermission).recordedAt) &&
  !Number.isNaN(Date.parse((p as SiteQuotePermission).recordedAt));
/**
 * Never in a public link: an id that opens something elsewhere (`/people/public/:tenantId/…`
 * would hand out the tenant id, review F12), whatever the scheme.
 */
const INTERNAL_IN_LINK =
  /(?:^|[^a-z0-9])(?:ten|ath|per|usr|fil|gdn|stf|tea|scp|pln|evt)_[A-Za-z0-9]/i;
const PEOPLE_PUBLIC = /\/people\/public\//i;

const has = (t: SiteText | undefined, l: SiteLocale) => !!t?.[l]?.trim();

/**
 * Problems with a v2 document. `complete: false` is the save check: only what could make a page
 * unsafe or malformed (types, limits, link schemes, ids). `complete: true` adds what publishing
 * needs (required text in the default language, a home page, links to pages that exist, live
 * sections with something chosen). Empty = fine. Messages name where, for the editor.
 */
export function siteV2Problems(doc: SiteDocumentV2, opts: { complete: boolean }): string[] {
  const out: string[] = [];
  const full = opts.complete;
  if (!doc || typeof doc !== "object" || doc.schema !== 2) return ["schema: must be 2"];
  const d = doc.defaultLocale;
  if (!(SITE_LOCALES as readonly string[]).includes(d))
    return [`language ${String(d)} is not available`];
  const pages = Array.isArray(doc.pages) ? doc.pages : [];
  const paths = new Set(pages.map((p) => p?.path));

  const text = (where: string, t: SiteText | undefined, max: number, required: boolean) => {
    if (t === undefined || t === null) {
      if (required && full) out.push(`${where}: write it`);
      return;
    }
    if (typeof t !== "object" || Array.isArray(t)) {
      out.push(`${where}: must be text per language`);
      return;
    }
    for (const [lang, v] of Object.entries(t)) {
      if (!(SITE_LOCALES as readonly string[]).includes(lang))
        out.push(`${where}: language ${lang} is not available`);
      else if (typeof v !== "string") out.push(`${where}: ${lang} must be text`);
      else if (v.length > siteLimitAtLeast(max, lang as SiteLocale))
        out.push(`${where}: longer than ${siteLimitAtLeast(max, lang as SiteLocale)} characters`);
    }
    if (required && full && !has(t, d)) out.push(`${where}: write it in ${d}`);
  };

  const href = (where: string, h: unknown, rule: { external: RegExp; page: boolean }) => {
    if (typeof h !== "string" || h.length === 0) {
      out.push(`${where}: add a link`);
      return;
    }
    if (h.length > SITE_LIMITS.url) out.push(`${where}: link is too long`);
    else if (INTERNAL_IN_LINK.test(h) || PEOPLE_PUBLIC.test(h))
      out.push(`${where}: this link can't be on a public page`);
    else if (h.startsWith("/")) {
      const [path, anchor] = h.split("#", 2) as [string, string | undefined];
      if (!rule.page || !PATH.test(path) || (anchor !== undefined && !ANCHOR.test(anchor)))
        out.push(`${where}: link must look like /programs`);
      else if (full && !paths.has(path)) out.push(`${where}: no page at ${path}`);
    } else if (!rule.external.test(h))
      out.push(`${where}: link must be a page, https://, mailto: or tel:`);
  };

  const link = (where: string, l: SiteLink | null | undefined, required: boolean) => {
    if (l === null || l === undefined) {
      if (required) out.push(`${where}: add a link`);
      return;
    }
    if (typeof l !== "object") {
      out.push(`${where}: add a link`);
      return;
    }
    text(`${where}.label`, l.label, SITE_LIMITS.label, true);
    href(where, l.href, { external: EXTERNAL, page: true });
  };

  const list = <T>(where: string, v: T[] | undefined, max: number, required: boolean): T[] => {
    if (v === undefined) {
      if (required && full) out.push(`${where}: add an item`);
      return [];
    }
    if (!Array.isArray(v)) {
      out.push(`${where}: must be a list`);
      return [];
    }
    if (v.length > max) out.push(`${where}: at most ${max}`);
    if (required && full && v.length === 0) out.push(`${where}: add an item`);
    return v.slice(0, max);
  };

  const oneOf = (where: string, v: unknown, allowed: readonly unknown[]) => {
    if (v !== undefined && v !== null && !allowed.includes(v))
      out.push(`${where}: choose one of ${allowed.join(", ")}`);
  };

  const choices = (
    where: string,
    kind: SiteLiveKind,
    items: SiteChoice[] | undefined,
    own?: { field: string; pattern: RegExp; max: number },
  ) => {
    const refs = new Set<string>();
    const field = own?.field ?? "items";
    const pattern = own?.pattern ?? REF[kind];
    const max = own?.max ?? SITE_V2_LIMITS.choices;
    for (const [k, c] of list(`${where}.${field}`, items, max, !own).entries()) {
      const at = `${where}.${field}[${k}]`;
      if (!c || typeof c !== "object") {
        out.push(`${at}: not a choice`);
        continue;
      }
      if (typeof c.ref !== "string" || !pattern.test(c.ref)) out.push(`${at}: not a record`);
      else if (refs.has(c.ref)) out.push(`${at}: chosen twice`);
      else refs.add(c.ref);
      text(`${at}.label`, c.label, SITE_LIMITS.title, true);
      text(`${at}.description`, c.description, SITE_LIMITS.title * 3, false);
      text(`${at}.place`, c.place, SITE_LIMITS.title, false);
      text(`${at}.address`, c.address, SITE_LIMITS.title * 2, false);
    }
  };

  /** One branch a section names (`scp_…`) with the words the academy typed for it, or none. */
  const branchChoice = (where: string, field: string, c: SiteChoice | null | undefined) => {
    if (c === undefined || c === null) return;
    const at = `${where}.${field}`;
    if (typeof c !== "object" || Array.isArray(c)) {
      out.push(`${at}: not a choice`);
      return;
    }
    if (typeof c.ref !== "string" || !REF.branches.test(c.ref)) out.push(`${at}: not a record`);
    text(`${at}.label`, c.label, SITE_LIMITS.title, true);
    text(`${at}.address`, c.address, SITE_LIMITS.title * 2, false);
  };

  /**
   * A picture as the document stores it. Who is in it is the editor's declaration and is checked
   * on every save: a picture of athletes must tag them (untagged children are not allowed), and
   * only a picture of athletes may tag anyone. Its description is needed to publish.
   */
  const image = (where: string, img: SiteImage | null | undefined, required: boolean) => {
    if (img === undefined || img === null) {
      if (required && full) out.push(`${where}: add a picture`);
      return;
    }
    if (typeof img !== "object" || Array.isArray(img)) {
      out.push(`${where}: not a picture`);
      return;
    }
    if (!isDocumentImageKey(img.key)) out.push(`${where}.key: not a picture of this website`);
    text(`${where}.alt`, img.alt, SITE_V2_LIMITS.imageAlt, true);
    if (!(SITE_IMAGE_PEOPLE as readonly unknown[]).includes(img.people))
      out.push(`${where}.people: say who is in the picture: nobody, staff or athletes`);
    if (img.people === "athletes") {
      const tagged = img.athletes;
      if (!Array.isArray(tagged) || tagged.length === 0)
        out.push(`${where}.athletes: tag every athlete in the picture`);
      else {
        if (tagged.length > SITE_V2_LIMITS.imageAthletes)
          out.push(`${where}.athletes: at most ${SITE_V2_LIMITS.imageAthletes}`);
        if (tagged.some((t) => typeof t !== "string" || !ATHLETE.test(t)))
          out.push(`${where}.athletes: not an athlete`);
        else if (new Set(tagged).size !== tagged.length)
          out.push(`${where}.athletes: tagged twice`);
      }
    } else if (img.athletes !== undefined && !(Array.isArray(img.athletes) && !img.athletes.length))
      out.push(`${where}.athletes: only a picture of athletes tags anyone`);
    if (img.focal !== undefined && !isFocal(img.focal))
      out.push(`${where}.focal: x and y between 0 and 1`);
  };

  /**
   * A link block's address (video, map, social): https, the service's own link, never embed code
   * or an internal id. Empty while typing is fine; publishing needs it.
   */
  const blockUrl = (where: string, u: unknown, kind: "video" | "map" | "social") => {
    if (u === undefined || u === null || u === "") {
      if (full) out.push(`${where}: add a link`);
      return;
    }
    if (typeof u !== "string") {
      out.push(`${where}: add a link`);
      return;
    }
    if (u.length > SITE_LIMITS.url) out.push(`${where}: link is too long`);
    else if (INTERNAL_IN_LINK.test(u) || PEOPLE_PUBLIC.test(u))
      out.push(`${where}: this link can't be on a public page`);
    else {
      const p = embedLinkProblem(kind, u);
      if (p) out.push(`${where}: ${p}`);
      else if (!HTTPS.test(u.trim())) out.push(`${where}: must be an https:// address`);
    }
  };

  /** A yes or no switch. */
  const flag = (where: string, v: unknown) => {
    if (v !== undefined && typeof v !== "boolean") out.push(`${where}: must be yes or no`);
  };

  const seo = (where: string, s: SiteSeo | undefined, site = false) => {
    if (!s) return;
    text(`${where}.title`, s.title, SITE_LIMITS.title, false);
    text(`${where}.description`, s.description, SITE_LIMITS.seoDescription, false);
    if (
      s.ogImage &&
      (typeof s.ogImage !== "string" ||
        !HTTPS.test(s.ogImage) ||
        s.ogImage.length > SITE_LIMITS.url)
    )
      out.push(`${where}.ogImage: must be an https:// image address`);
    // The share picture is one of the academy's own website pictures; who is in it is checked
    // against the registered picture when publishing (marketing `requireShareImagesAllowed`).
    if (s.ogImageKey !== undefined && s.ogImageKey !== null && !isDocumentImageKey(s.ogImageKey))
      out.push(`${where}.ogImageKey: not a picture of this website`);
    if (s.noIndex !== undefined && typeof s.noIndex !== "boolean")
      out.push(`${where}.noIndex: must be yes or no`);
    // The Search Console code belongs to the whole site (Google verifies the home page).
    if (s.googleVerification !== undefined) {
      const p = site
        ? googleVerificationProblem(s.googleVerification)
        : "only the whole site has a Google verification code";
      if (p) out.push(`${where}.googleVerification: ${p}`);
    }
  };

  // size: everything after this walks the document, so refuse a huge one first
  let bytes = 0;
  try {
    bytes = new TextEncoder().encode(JSON.stringify(doc)).length;
  } catch {
    return ["document: not JSON"];
  }
  if (bytes > SITE_V2_LIMITS.documentBytes)
    return [`document: larger than ${SITE_V2_LIMITS.documentBytes / 1024} KB`];

  // site
  const locales = list("locales", doc.locales, SITE_LOCALES.length, false);
  for (const l of locales)
    if (!(SITE_LOCALES as readonly string[]).includes(l))
      out.push(`locales: ${String(l)} is not available`);
  if (!locales.includes(d)) out.push(`locales: must include ${d}`);
  if (doc.betaConfirmed !== undefined) {
    if (!Array.isArray(doc.betaConfirmed)) out.push("betaConfirmed: must be a list of languages");
    else
      for (const l of doc.betaConfirmed)
        if (!(SITE_LOCALES as readonly string[]).includes(l))
          out.push(`betaConfirmed: ${String(l)} is not available`);
  }
  if (!doc.design || typeof doc.design !== "object") out.push("design: missing");
  else {
    oneOf("design.preset", doc.design.preset, ["bold", "clean", "night"]);
    oneOf("design.mode", doc.design.mode, ["system", "light", "dark"]);
    oneOf("design.type", doc.design.type, SITE_TYPE_PAIRINGS);
    if (
      doc.design.visitorThemeSwitch !== undefined &&
      typeof doc.design.visitorThemeSwitch !== "boolean"
    )
      out.push("design.visitorThemeSwitch: must be yes or no");
  }
  if (doc.announcement) {
    const an = doc.announcement;
    text("announcement.text", an.text, SITE_V2_LIMITS.announcement, true);
    link("announcement.link", an.link, false);
    if (an.link && typeof an.link === "object" && an.link.label)
      for (const l of SITE_LOCALES) {
        const w = (an.link.label as Record<string, unknown>)[l];
        if (typeof w === "string" && w.length > SITE_V2_LIMITS.announcementLink)
          out.push(
            `announcement.link.label.${l}: at most ${SITE_V2_LIMITS.announcementLink} characters`,
          );
      }
    for (const k of ["startsAt", "endsAt"] as const) {
      const v = an[k];
      if (v !== undefined && v !== null && (typeof v !== "string" || !INSTANT.test(v)))
        out.push(`announcement.${k}: not a date and time`);
    }
    if (
      typeof an.startsAt === "string" &&
      typeof an.endsAt === "string" &&
      INSTANT.test(an.startsAt) &&
      INSTANT.test(an.endsAt) &&
      Date.parse(an.endsAt) <= Date.parse(an.startsAt)
    )
      out.push("announcement.endsAt: the end must be after the start");
    if (an.offerRef !== undefined && an.offerRef !== null) {
      if (!isSiteOfferRef(an.offerRef)) out.push("announcement.offerRef: not an offer");
      else if (
        !(doc.pages ?? []).some((p) =>
          (p?.sections ?? []).some(
            (s) =>
              s?.kind === "fees" &&
              Array.isArray((s as SiteFeesSection).offers) &&
              ((s as SiteFeesSection).offers ?? []).some((c) => c?.ref === an.offerRef),
          ),
        )
      )
        out.push("announcement.offerRef: choose an offer shown in Fees and offers");
    }
  }
  for (const [i, l] of list(
    "header.links",
    doc.header?.links,
    SITE_LIMITS.menuLinks,
    false,
  ).entries())
    link(`header.links[${i}]`, l, true);
  link("header.button", doc.header?.button, false);
  for (const [i, l] of list(
    "footer.links",
    doc.footer?.links,
    SITE_LIMITS.menuLinks,
    false,
  ).entries())
    link(`footer.links[${i}]`, l, true);
  text("footer.tagline", doc.footer?.tagline, SITE_LIMITS.title, false);
  seo("seo", doc.seo, true);
  if (doc.appBanner !== undefined && doc.appBanner !== null) {
    if (typeof doc.appBanner !== "object" || Array.isArray(doc.appBanner))
      out.push("appBanner: must be a yes or no per place");
    else
      for (const [k, v] of Object.entries(doc.appBanner)) {
        if (!(SITE_APP_PLACES as readonly string[]).includes(k))
          out.push(`appBanner.${k}: not a place the app is offered`);
        else flag(`appBanner.${k}`, v);
      }
  }
  if (doc.generated !== undefined && doc.generated !== null) {
    if (typeof doc.generated !== "object" || Array.isArray(doc.generated))
      out.push("generated: must be a yes or no per kind");
    else
      for (const [k, v] of Object.entries(doc.generated)) {
        if (!(SITE_GENERATED_KINDS as readonly string[]).includes(k))
          out.push(`generated.${k}: not a generated page`);
        else if (typeof v !== "boolean") out.push(`generated.${k}: must be yes or no`);
      }
  }

  // pages
  if (pages.length === 0) out.push("pages: add a home page");
  if (pages.length > SITE_LIMITS.pages) out.push(`pages: at most ${SITE_LIMITS.pages} pages`);
  if (full && pages.length && !paths.has("/")) out.push("pages: add a home page (/)");
  const ids = new Set<string>();
  const id = (where: string, v: unknown) => {
    if (typeof v !== "string" || !ID.test(v)) out.push(`${where}.id: not a valid id`);
    else if (ids.has(v)) out.push(`${where}.id: ${v} is used twice`);
    else ids.add(v);
  };
  const seenPaths = new Set<string>();
  for (const [i, page] of pages.slice(0, SITE_LIMITS.pages).entries()) {
    const where = `pages[${i}]`;
    if (!page || typeof page !== "object") {
      out.push(`${where}: not a page`);
      continue;
    }
    id(where, page.id);
    if (typeof page.path !== "string" || !PATH.test(page.path))
      out.push(`${where}: path must look like /programs`);
    else if (seenPaths.has(page.path)) out.push(`${where}: ${page.path} is used twice`);
    else seenPaths.add(page.path);
    text(`${where}.title`, page.title, SITE_LIMITS.title, true);
    seo(`${where}.seo`, page.seo);
    for (const [j, s] of list(
      `${where}.sections`,
      page.sections,
      SITE_LIMITS.sectionsPerPage,
      false,
    ).entries())
      section(`${where}.sections[${j}]`, s);
  }
  return out;

  function section(where: string, s: SiteSectionV2) {
    if (!s || typeof s !== "object") {
      out.push(`${where}: not a section`);
      return;
    }
    id(where, s.id);
    oneOf(`${where}.spacing`, s.spacing, ["compact", "regular", "roomy"]);
    if (
      s.anchor !== undefined &&
      s.anchor !== null &&
      (typeof s.anchor !== "string" || !ANCHOR.test(s.anchor) || s.anchor.length > 40)
    )
      out.push(`${where}.anchor: lowercase words and hyphens only`);
    if (s.hidden !== undefined && typeof s.hidden !== "boolean")
      out.push(`${where}.hidden: must be yes or no`);
    switch (s.kind) {
      case "hero":
        text(`${where}.eyebrow`, s.eyebrow, SITE_V2_LIMITS.eyebrow, false);
        text(`${where}.title`, s.title, SITE_LIMITS.title, true);
        text(`${where}.subtitle`, s.subtitle, SITE_LIMITS.title * 2, false);
        oneOf(`${where}.background`, s.background, ["brand", "pattern", "plain", "photo"]);
        oneOf(`${where}.layout`, s.layout, ["start", "center", "split"]);
        link(`${where}.cta`, s.cta, false);
        link(`${where}.secondary`, s.secondary, false);
        image(`${where}.image`, s.image, s.background === "photo");
        return;
      case "text":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.body`, s.body, SITE_LIMITS.body, true);
        image(`${where}.image`, s.image, false);
        oneOf(`${where}.imageSide`, s.imageSide, ["start", "end"]);
        return;
      case "gallery": {
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.intro`, s.intro, SITE_LIMITS.title * 2, false);
        const keys = new Set<string>();
        for (const [k, it] of list(
          `${where}.items`,
          s.items,
          SITE_V2_LIMITS.galleryItems,
          true,
        ).entries()) {
          image(`${where}.items[${k}]`, it, true);
          if (it && typeof it === "object" && typeof it.key === "string") {
            if (keys.has(it.key)) out.push(`${where}.items[${k}]: shown twice`);
            keys.add(it.key);
          }
        }
        return;
      }
      case "quotes":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        for (const [k, it] of list(
          `${where}.items`,
          s.items,
          SITE_V2_LIMITS.quoteItems,
          true,
        ).entries()) {
          const at = `${where}.items[${k}]`;
          if (!it || typeof it !== "object") {
            out.push(`${at}: not a review`);
            continue;
          }
          text(`${at}.quote`, it.quote, SITE_V2_LIMITS.quote, true);
          text(`${at}.role`, it.role, SITE_V2_LIMITS.quoteRole, true);
          // Never public without the guardian's permission, recorded by a member (who + when).
          if (it.permission === undefined || it.permission === null) {
            if (full) out.push(`${at}.permission: confirm you have permission to show it`);
          } else if (!isQuotePermission(it.permission))
            out.push(`${at}.permission: not a recorded permission`);
        }
        return;
      case "features":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.intro`, s.intro, SITE_LIMITS.title * 2, false);
        oneOf(`${where}.tone`, s.tone, ["plain", "dark", "brand"]);
        for (const [k, it] of list(
          `${where}.items`,
          s.items,
          SITE_LIMITS.featureItems,
          true,
        ).entries()) {
          text(`${where}.items[${k}].title`, it?.title, SITE_LIMITS.title, true);
          text(`${where}.items[${k}].body`, it?.body, SITE_LIMITS.body / 4, false);
          if (it?.icon !== undefined && it.icon !== null && !isSitePictogram(it.icon))
            out.push(`${where}.items[${k}].icon: choose a pictogram from the list`);
        }
        return;
      case "numbers":
        for (const [k, it] of list(
          `${where}.items`,
          s.items,
          SITE_V2_LIMITS.numberItems,
          true,
        ).entries()) {
          text(`${where}.items[${k}].value`, it?.value, SITE_V2_LIMITS.numberValue, true);
          text(`${where}.items[${k}].label`, it?.label, SITE_LIMITS.label * 2, true);
        }
        return;
      case "faq":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        for (const [k, it] of list(
          `${where}.items`,
          s.items,
          SITE_V2_LIMITS.faqItems,
          true,
        ).entries()) {
          text(`${where}.items[${k}].question`, it?.question, SITE_LIMITS.title * 2, true);
          text(`${where}.items[${k}].answer`, it?.answer, SITE_LIMITS.body / 2, true);
        }
        return;
      case "cta":
        text(`${where}.title`, s.title, SITE_LIMITS.title, true);
        text(`${where}.body`, s.body, SITE_LIMITS.title * 2, false);
        oneOf(`${where}.tone`, s.tone, ["plain", "dark", "brand"]);
        link(`${where}.link`, s.link, true);
        link(`${where}.secondary`, s.secondary, false);
        return;
      case "contact":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.address`, s.address, SITE_LIMITS.title * 2, false);
        text(`${where}.city`, s.city, SITE_LIMITS.title, false);
        text(`${where}.region`, s.region, SITE_LIMITS.title, false);
        if (
          s.email &&
          (typeof s.email !== "string" || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s.email))
        )
          out.push(`${where}.email: not an email address`);
        if (s.phone && (typeof s.phone !== "string" || !/^\+?[0-9 ()-]{3,20}$/.test(s.phone)))
          out.push(`${where}.phone: not a phone number`);
        if (
          s.postalCode &&
          (typeof s.postalCode !== "string" || !/^[A-Za-z0-9 -]{2,12}$/.test(s.postalCode))
        )
          out.push(`${where}.postalCode: not a postal code`);
        if (s.country && (typeof s.country !== "string" || !/^[A-Z]{2}$/.test(s.country)))
          out.push(`${where}.country: use the two-letter country code, like AE`);
        for (const [k, u] of list(
          `${where}.social`,
          s.social,
          SITE_LIMITS.socialLinks,
          false,
        ).entries())
          if (typeof u !== "string" || !HTTPS.test(u) || u.length > SITE_LIMITS.url)
            out.push(`${where}.social[${k}]: must be an https:// address`);
        if (full && !s.email && !s.phone && !s.address)
          out.push(`${where}: add an email, phone or address`);
        return;
      case "events":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        for (const [k, e] of list(
          `${where}.items`,
          s.items,
          SITE_LIMITS.eventItems,
          true,
        ).entries())
          event(`${where}.items[${k}]`, e);
        return;
      case "programmes":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.intro`, s.intro, SITE_LIMITS.title * 2, false);
        choices(where, "programmes", s.items);
        if (s.showFee !== undefined && typeof s.showFee !== "boolean")
          out.push(`${where}.showFee: must be yes or no`);
        link(`${where}.register`, s.register, false);
        return;
      case "schedule":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        choices(where, "schedule", s.items);
        oneOf(`${where}.weekStart`, s.weekStart, ["sat", "sun", "mon"]);
        return;
      case "trials":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        choices(where, "trials", s.items);
        link(`${where}.booking`, s.booking, false);
        return;
      case "fees":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.note`, s.note, SITE_LIMITS.title * 2, false);
        text(`${where}.offersNote`, s.offersNote, SITE_V2_LIMITS.offersNote, false);
        choices(where, "fees", s.items);
        choices(where, "fees", s.offers, {
          field: "offers",
          pattern: OFFER_REF,
          max: SITE_V2_LIMITS.offers,
        });
        choices(where, "fees", s.camps, {
          field: "camps",
          pattern: CAMP_REF,
          max: SITE_V2_LIMITS.camps,
        });
        return;
      case "branches":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        choices(where, "branches", s.items);
        return;
      case "coaches":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.intro`, s.intro, SITE_LIMITS.title * 2, false);
        choices(where, "coaches", s.items);
        return;
      case "news":
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.intro`, s.intro, SITE_LIMITS.title * 2, false);
        oneOf(`${where}.show`, s.show, SITE_NEWS_SHOW);
        return;
      case "results":
        out.push(
          ...siteResultsProblems(s, where, {
            complete: opts.complete,
            defaultLocale: doc.defaultLocale,
          }),
        );
        return;
      case "video":
        text(`${where}.title`, s.title, SITE_BLOCK_LIMITS.blockTitle, false);
        blockUrl(`${where}.url`, s.url, "video");
        image(`${where}.image`, s.image, false);
        return;
      case "social":
        text(`${where}.title`, s.title, SITE_BLOCK_LIMITS.blockTitle, false);
        text(`${where}.caption`, s.caption, SITE_BLOCK_LIMITS.caption, false);
        blockUrl(`${where}.url`, s.url, "social");
        image(`${where}.image`, s.image, false);
        return;
      case "map":
        text(`${where}.title`, s.title, SITE_BLOCK_LIMITS.blockTitle, false);
        text(`${where}.body`, s.body, SITE_LIMITS.title * 2, false);
        text(`${where}.place`, s.place, SITE_LIMITS.title, false);
        text(`${where}.label`, s.label, SITE_LIMITS.label, false);
        blockUrl(`${where}.url`, s.url, "map");
        return;
      case "download":
        text(`${where}.title`, s.title, SITE_BLOCK_LIMITS.blockTitle, true);
        text(`${where}.body`, s.body, SITE_LIMITS.title * 2, false);
        text(`${where}.label`, s.label, SITE_BLOCK_LIMITS.downloadLabel, false);
        download(`${where}.file`, s.file);
        return;
      case "openday": {
        if (s.date === undefined || s.date === null || s.date === "") {
          if (full) out.push(`${where}.date: choose the day`);
        } else if (!isSiteDay(s.date)) out.push(`${where}.date: choose a real day`);
        text(`${where}.title`, s.title, SITE_BLOCK_LIMITS.openDayTitle, true);
        text(`${where}.body`, s.body, SITE_LIMITS.title * 2, false);
        const time = (k: "startTime" | "endTime") => {
          const v = s[k];
          if (v === undefined || v === null || v === "") return null;
          if (typeof v !== "string" || !SITE_TIME.test(v)) {
            out.push(`${where}.${k}: a time like 10:00`);
            return null;
          }
          return v;
        };
        const start = time("startTime");
        const end = time("endTime");
        if (start && end && end <= start)
          out.push(`${where}.endTime: the end must be after the start`);
        for (const k of ["showFrom", "showUntil"] as const) {
          const v = s[k];
          if (v !== undefined && v !== null && (typeof v !== "string" || !INSTANT.test(v)))
            out.push(`${where}.${k}: not a date and time`);
        }
        const from = instantMs(s.showFrom);
        const until = instantMs(s.showUntil);
        if (from !== null && until !== null && until <= from)
          out.push(`${where}.showUntil: the end must be after the start`);
        branchChoice(where, "branch", s.branch);
        link(`${where}.cta`, s.cta, false);
        link(`${where}.secondary`, s.secondary, false);
        return;
      }
      case "partners": {
        text(`${where}.title`, s.title, SITE_BLOCK_LIMITS.partnerTitle, false);
        text(`${where}.intro`, s.intro, SITE_LIMITS.title * 2, false);
        for (const [k, it] of list(
          `${where}.items`,
          s.items,
          SITE_BLOCK_LIMITS.partnerItems,
          true,
        ).entries()) {
          const at = `${where}.items[${k}]`;
          if (!it || typeof it !== "object") {
            out.push(`${at}: not an organisation`);
            continue;
          }
          text(`${at}.name`, it.name, SITE_BLOCK_LIMITS.partnerName, true);
          oneOf(`${at}.group`, it.group, SITE_PARTNER_GROUPS);
          if (it.icon !== undefined && it.icon !== null && !isSitePictogram(it.icon))
            out.push(`${at}.icon: choose a pictogram from the list`);
          if (it.href !== undefined && it.href !== null && it.href !== "") {
            if (
              typeof it.href !== "string" ||
              !HTTPS.test(it.href) ||
              it.href.length > SITE_LIMITS.url
            )
              out.push(`${at}.href: must be an https:// address`);
            else if (INTERNAL_IN_LINK.test(it.href) || PEOPLE_PUBLIC.test(it.href))
              out.push(`${at}.href: this link can't be on a public page`);
          }
          image(`${at}.logo`, it.logo, false);
          // A logo shows no people: the same gate, declared "nobody" (canvas SiteSectionsText).
          if (it.logo && typeof it.logo === "object" && it.logo.people !== "none")
            out.push(`${at}.logo.people: a logo must show no people`);
        }
        return;
      }
      case "form": {
        if (s.variant === undefined || s.variant === null)
          out.push(`${where}.variant: choose a form`);
        else oneOf(`${where}.variant`, s.variant, SITE_FORM_KINDS);
        text(`${where}.title`, s.title, SITE_LIMITS.title, false);
        text(`${where}.intro`, s.intro, SITE_BLOCK_LIMITS.formWords, false);
        text(`${where}.doneText`, s.doneText, SITE_BLOCK_LIMITS.formWords, false);
        branchChoice(where, "branch", s.branch);
        if (s.programmes !== undefined && s.programmes !== null) {
          if (Array.isArray(s.programmes) && s.programmes.length === 0)
            out.push(`${where}.programmes: tick at least one programme, or choose every programme`);
          else
            choices(where, "programmes", s.programmes, {
              field: "programmes",
              pattern: REF.programmes,
              max: SITE_BLOCK_LIMITS.formProgrammes,
            });
        }
        return;
      }
      case "app": {
        // The heading is what the section is called on the page: required to publish.
        text(`${where}.title`, s.title, SITE_LIMITS.title, true);
        text(`${where}.intro`, s.intro, SITE_BLOCK_LIMITS.appIntro, false);
        for (const k of SITE_APP_SECTION_SWITCHES) {
          const v = s[k];
          if (v !== undefined && v !== null && typeof v !== "boolean")
            out.push(`${where}.${k}: on or off`);
        }
        if (full && SITE_APP_SECTION_SWITCHES.every((k) => !siteAppSectionOn(s, k)))
          out.push(`${where}: turn on a badge or the QR code, families need a way to get the app`);
        return;
      }
      default:
        out.push(`${where}: unknown section ${String((s as { kind?: unknown }).kind)}`);
    }
  }

  /** A download's PDF: one of this site's files (`dl_…`) with a name a visitor may save. */
  function download(where: string, f: SiteDownloadFile | null | undefined) {
    if (f === undefined || f === null) {
      if (full) out.push(`${where}: choose a PDF`);
      return;
    }
    if (typeof f !== "object" || Array.isArray(f)) {
      out.push(`${where}: not a file`);
      return;
    }
    if (!isSiteDownloadKey(f.key)) out.push(`${where}.key: not a file of this website`);
    if (!isSiteDownloadName(f.name)) out.push(`${where}.name: a file name ending .pdf`);
  }

  function event(where: string, e: SiteEventItem | undefined) {
    if (!e || typeof e !== "object") {
      out.push(`${where}: add an event`);
      return;
    }
    if (!(SITE_EVENT_KINDS as readonly string[]).includes(e.type))
      out.push(`${where}.type: choose session, camp or trial`);
    text(`${where}.title`, e.title, SITE_LIMITS.title, true);
    text(`${where}.description`, e.description, SITE_LIMITS.body / 4, false);
    text(`${where}.venue`, e.venue, SITE_LIMITS.title, true);
    text(`${where}.address`, e.address, SITE_LIMITS.title * 2, true);
    text(`${where}.city`, e.city, SITE_LIMITS.title, false);
    if (e.country && (typeof e.country !== "string" || !/^[A-Z]{2}$/.test(e.country)))
      out.push(`${where}.country: use the two-letter country code, like AE`);
    const start = isSiteEventTime(e.startsAt);
    const end = isSiteEventTime(e.endsAt);
    if (!start || !end) out.push(`${where}: choose when it starts and ends`);
    else if (e.endsAt < e.startsAt) out.push(`${where}.endsAt: must not be before the start`);
    if (e.price) {
      if (!Number.isInteger(e.price.amountMinor) || e.price.amountMinor < 0)
        out.push(`${where}.price: must be a whole number of minor units, 0 or more`);
      if (typeof e.price.currency !== "string" || !/^[A-Z]{3}$/.test(e.price.currency))
        out.push(`${where}.price: use the three-letter currency code, like AED`);
    }
    if (e.bookingUrl) href(`${where}.bookingUrl`, e.bookingUrl, { external: HTTPS, page: true });
  }
}

/** The save check: nothing unsafe or malformed (half-typed work is fine). */
export const siteSafetyProblems = (doc: SiteDocumentV2): string[] =>
  siteV2Problems(doc, { complete: false });

/** The publish check: safe and complete. */
export const sitePublishProblems = (doc: SiteDocumentV2): string[] =>
  siteV2Problems(doc, { complete: true });

// --- public projection -------------------------------------------------------------------------

/** A hero as the public sees it: the picture only for a "photo" background, and only once public. */
export interface PublicHeroSection extends HeroFields {
  image?: PublicSiteImage | null;
}

export interface PublicTextSection extends TextFields {
  image?: PublicSiteImage | null;
}

/** The pictures that may be public now, in the academy's order. */
export interface PublicGallerySection extends SectionBase {
  kind: "gallery";
  title?: SiteText;
  intro?: SiteText;
  items: PublicSiteImage[];
}

/** A review as the public sees it: words and a role; who recorded the permission stays behind. */
export interface PublicQuoteItem {
  quote: SiteText;
  role: SiteText;
}

export interface PublicQuotesSection extends SectionBase {
  kind: "quotes";
  title?: SiteText;
  items: PublicQuoteItem[];
}

/** A section as the public sees it: choices of records, people tags and permissions removed. */
export type PublicSiteSection =
  | PublicHeroSection
  | PublicTextSection
  | SiteFeaturesSectionV2
  | SiteNumbersSection
  | SiteFaqSection
  | SiteCtaSectionV2
  | SiteContactSectionV2
  | SiteEventsSectionV2
  | PublicGallerySection
  | PublicQuotesSection
  | PublicProgrammesSection
  | PublicScheduleSection
  | PublicTrialsSection
  | PublicFeesSection
  | PublicBranchesSection
  | PublicCoachesSection
  | SiteNewsSection
  | PublicResultsSection
  | PublicVideoSection
  | PublicDownloadSection
  | PublicMapSection
  | PublicSocialSection
  | PublicOpenDaySection
  | PublicPartnersSection
  | PublicFormSection
  | SiteAppSection;

export interface PublicSitePage {
  id: string;
  path: string;
  title: SiteText;
  sections: PublicSiteSection[];
  seo?: SiteSeo;
}

/** What leaves the API for a v2 site: `publicSiteView`. */
export interface PublicSiteDocument {
  schema: 2;
  defaultLocale: SiteLocale;
  locales: SiteLocale[];
  design: SiteDesign;
  announcement: PublicSiteAnnouncement | null;
  header: { links: SiteLink[]; button: SiteLink | null };
  footer: { links: SiteLink[]; tagline?: SiteText };
  pages: PublicSitePage[];
  seo: SiteSeo;
  /** Which generated pages the site makes (absent: `SITE_GENERATED_DEFAULTS`). */
  generated?: SiteGenerated;
  /**
   * The app the site promotes and where (the `app` section, the phones banner, the done pages,
   * `/app`): present when the service passed it (`sitePromotedApp`), never the add-on's billing.
   */
  app?: PublicSiteApp;
}

/** What the service adds to the projection beyond pictures: downloads it vouches for, the app. */
export interface SitePublicExtras {
  /** No lookup, no file: a download section then shows without its file (fail closed). */
  downloads?: SiteDownloadLookup;
  app?: PublicSiteApp | null;
  /** The instant the view is made for (default: now). A scheduled or ended bar is left out. */
  now?: number | string | Date;
  /**
   * The editor's preview: the bar and the open day banner show whatever their dates say (their
   * state is the panel's to show).
   */
  announcementAlways?: boolean;
  /**
   * The offers on the site now, by internal ref to the public key their live item carries
   * (marketing's `liveOfferKeys`). The announcement's `offer` is set only for one of these;
   * without it no announcement carries an `offer`.
   */
  offers?: ReadonlyMap<string, string>;
  /**
   * The post links (as stored in a social section's `url`) whose post no longer exists, from
   * marketing's re-check; the section then leaves with `gone: true`. Without it none is gone.
   */
  socialGone?: ReadonlySet<string>;
}

const COMMON = ["id", "kind", "spacing", "anchor"] as const;

/** Per kind, the only keys that may leave the API (a whitelist: unknown stored keys never do). */
const PUBLIC_KEYS: Record<SiteSectionKindV2, readonly string[]> = {
  hero: [
    ...COMMON,
    "eyebrow",
    "title",
    "subtitle",
    "background",
    "layout",
    "cta",
    "secondary",
    "image",
  ],
  text: [...COMMON, "title", "body", "image", "imageSide"],
  gallery: [...COMMON, "title", "intro", "items"],
  quotes: [...COMMON, "title", "items"],
  coaches: [...COMMON, "title", "intro"],
  news: [...COMMON, "title", "intro", "show"],
  results: [...COMMON, "title", "intro", "show", "weeks"],
  features: [...COMMON, "title", "intro", "items", "tone"],
  numbers: [...COMMON, "items"],
  faq: [...COMMON, "title", "items"],
  cta: [...COMMON, "title", "body", "link", "secondary", "tone"],
  contact: [
    ...COMMON,
    "title",
    "email",
    "phone",
    "address",
    "city",
    "region",
    "postalCode",
    "country",
    "social",
  ],
  events: [...COMMON, "title", "items"],
  programmes: [...COMMON, "title", "intro", "showFee", "register"],
  schedule: [...COMMON, "title", "weekStart"],
  trials: [...COMMON, "title", "booking"],
  fees: [...COMMON, "title", "note", "offersNote"],
  branches: [...COMMON, "title"],
  video: [...COMMON, "title", "url", "image"],
  social: [...COMMON, "title", "caption", "url", "image"],
  download: [...COMMON, "title", "body", "label", "file"],
  map: [...COMMON, "title", "body", "place", "label", "url"],
  openday: [
    ...COMMON,
    "date",
    "startTime",
    "endTime",
    "title",
    "body",
    "cta",
    "secondary",
    "showFrom",
    "showUntil",
  ],
  partners: [...COMMON, "title", "intro", "items"],
  form: [...COMMON, "variant", "title", "intro", "doneText"],
  app: [...COMMON, "title", "intro", "appStore", "googlePlay", "qr"],
};

/** Nested objects get the same treatment: a link, a list item, an event. */
const LINK_KEYS = ["label", "href"] as const;
const LINK_FIELDS = new Set(["cta", "secondary", "link", "register", "booking"]);
const ITEM_KEYS: Partial<Record<SiteSectionKindV2, readonly string[]>> = {
  features: ["title", "body", "icon"],
  numbers: ["value", "label"],
  faq: ["question", "answer"],
  quotes: ["quote", "role"],
  events: [
    "type",
    "title",
    "description",
    "startsAt",
    "endsAt",
    "cancelled",
    "venue",
    "address",
    "city",
    "country",
    "price",
    "bookingUrl",
  ],
};

const cleanLink = (l: SiteLink | null | undefined): SiteLink | null =>
  l && typeof l === "object" ? only(l, LINK_KEYS) : null;

/**
 * What the owning service knows of a stored picture (marketing's site images): its size when it
 * may be public NOW (stored, scanned, and for a picture of athletes every tagged athlete's photo
 * consent standing), else null. The projection asks for every picture it would show.
 */
export type SiteImageLookup = (image: SiteImage) => { width: number; height: number } | null;

/** No lookup, no picture: nothing is public until the service vouches for it (fail closed). */
const NO_IMAGES: SiteImageLookup = () => null;

const positive = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

/** A picture as it may leave the API, or null: never who is in it or who was tagged. */
function publicImage(img: unknown, lookup: SiteImageLookup): PublicSiteImage | null {
  if (!img || typeof img !== "object") return null;
  const i = img as SiteImage;
  if (!isDocumentImageKey(i.key)) return null;
  if (!(SITE_IMAGE_PEOPLE as readonly unknown[]).includes(i.people)) return null;
  // Untagged children are never public, whatever the lookup says.
  if (i.people === "athletes" && !(Array.isArray(i.athletes) && i.athletes.length > 0)) return null;
  const size = lookup(i);
  if (!size || !positive(size.width) || !positive(size.height)) return null;
  return {
    key: i.key,
    alt: i.alt && typeof i.alt === "object" ? i.alt : {},
    width: size.width,
    height: size.height,
    ...(isFocal(i.focal) ? { focal: { x: i.focal.x, y: i.focal.y } } : {}),
  };
}

/** A download as it may leave the API, or null: only a file the service vouches for now. */
function publicDownload(
  f: unknown,
  lookup: SiteDownloadLookup | undefined,
): PublicSiteDownload | null {
  if (!lookup || !f || typeof f !== "object") return null;
  const d = f as SiteDownloadFile;
  if (!isSiteDownloadKey(d.key) || !isSiteDownloadName(d.name)) return null;
  const size = lookup(d);
  if (!size || !positive(size.bytes)) return null;
  return { key: d.key, name: d.name, bytes: size.bytes };
}

function cleanSection(
  s: SiteSectionV2,
  images: SiteImageLookup,
  extras: SitePublicExtras,
): PublicSiteSection | null {
  const out = only(s, PUBLIC_KEYS[s.kind]) as unknown as Record<string, unknown>;
  for (const k of Object.keys(out)) if (LINK_FIELDS.has(k)) out[k] = cleanLink(out[k] as SiteLink);
  if (s.kind === "quotes" && Array.isArray(out.items))
    // A review without a recorded permission never leaves (the publish check refuses it too).
    out.items = (out.items as SiteQuoteItem[]).filter((it) => isQuotePermission(it?.permission));
  const itemKeys = ITEM_KEYS[s.kind];
  if (itemKeys && Array.isArray(out.items))
    out.items = (out.items as object[]).map((it) => {
      const item = only(it, itemKeys) as Record<string, unknown>;
      if (item.price && typeof item.price === "object")
        item.price = only(item.price as object, ["amountMinor", "currency"]);
      // A feature's pictogram leaves only as a name of the brand set (none otherwise).
      if (s.kind === "features" && !isSitePictogram(item.icon)) delete item.icon;
      return item;
    });
  if (s.kind === "gallery")
    out.items = (Array.isArray(s.items) ? s.items : []).flatMap(
      (it) => publicImage(it, images) ?? [],
    );
  if (s.kind === "hero") {
    // The picture only for a photo background; a picture that isn't public: none (the site
    // draws the brand illustration).
    if (s.background === "photo") out.image = publicImage(s.image, images);
    else delete out.image;
  }
  if (s.kind === "text" || s.kind === "video" || s.kind === "social") {
    const img = publicImage(s.image, images);
    if (img) out.image = img;
    else delete out.image;
  }
  // Link blocks leave only with a link the block accepts today, and the service read from it.
  if (s.kind === "video") {
    const v = typeof s.url === "string" ? parseVideoLink(s.url) : null;
    if (!v) return null;
    out.url = s.url.trim();
    out.service = v.service;
  }
  if (s.kind === "social") {
    const service =
      typeof s.url === "string" && !embedLinkProblem("social", s.url) ? socialService(s.url) : null;
    if (!service || !s.url.trim()) return null;
    out.url = s.url.trim();
    out.service = service;
    if (extras.socialGone?.has(s.url.trim())) out.gone = true;
  }
  if (s.kind === "map") {
    const service =
      typeof s.url === "string" && !embedLinkProblem("map", s.url) ? mapService(s.url) : null;
    if (!service || !s.url.trim()) return null;
    out.url = s.url.trim();
    out.service = service;
  }
  if (s.kind === "download") out.file = publicDownload(s.file, extras.downloads);
  if (s.kind === "openday") {
    if (!isSiteDay(s.date)) return null;
    // The banner shows only inside its window (the editor's preview shows it whatever it says).
    if (!extras.announcementAlways && openDayState(s, extras.now) !== "live") return null;
    const b = s.branch;
    if (b && typeof b === "object" && b.label && typeof b.label === "object")
      out.place = {
        label: b.label,
        ...(b.address && typeof b.address === "object" ? { address: b.address } : {}),
      };
  }
  if (s.kind === "form" && !(SITE_FORM_KINDS as readonly unknown[]).includes(s.variant))
    return null;
  if (s.kind === "partners")
    out.items = (Array.isArray(s.items) ? s.items : []).flatMap((it) => {
      if (!it || typeof it !== "object") return [];
      const item: PublicPartnerItem = {
        name: it.name && typeof it.name === "object" ? it.name : {},
      };
      // A logo only when it declares nobody in it and the service vouches for it.
      const logo = it.logo?.people === "none" ? publicImage(it.logo, images) : null;
      if (logo) item.logo = logo;
      if (typeof it.href === "string" && HTTPS.test(it.href) && !INTERNAL_IN_LINK.test(it.href))
        item.href = it.href;
      if ((SITE_PARTNER_GROUPS as readonly unknown[]).includes(it.group)) item.group = it.group;
      if (isSitePictogram(it.icon)) item.icon = it.icon;
      return [item];
    });
  return out as unknown as PublicSiteSection;
}

/**
 * The pictures a document uses (pure): hero photos, text pictures and gallery items, in document
 * order, once per key. `shown` keeps only what a visitor could see (visible pages and sections,
 * a hero picture only with a photo background), for the service to look up before projecting;
 * without it every stored picture counts (for the purge).
 */
export function siteImagesOf(doc: SiteDocumentV2, opts: { shown?: boolean } = {}): SiteImage[] {
  const seen = new Map<string, SiteImage>();
  const add = (img: SiteImage | null | undefined) => {
    if (img && typeof img === "object" && isDocumentImageKey(img.key) && !seen.has(img.key))
      seen.set(img.key, img);
  };
  for (const p of Array.isArray(doc?.pages) ? doc.pages : []) {
    if (opts.shown && p.hidden) continue;
    for (const s of Array.isArray(p.sections) ? p.sections : []) {
      if (opts.shown && s.hidden) continue;
      if (s.kind === "hero" && (!opts.shown || s.background === "photo")) add(s.image);
      if (s.kind === "text" || s.kind === "video" || s.kind === "social") add(s.image);
      if (s.kind === "gallery" && Array.isArray(s.items)) s.items.forEach(add);
      if (s.kind === "partners" && Array.isArray(s.items))
        for (const it of s.items) if (it && typeof it === "object") add(it.logo);
    }
  }
  return [...seen.values()];
}

/**
 * The PDFs a document's download sections use (pure), once per key, in document order. `shown`
 * keeps only what a visitor could see (visible pages and sections); without it every stored file
 * counts (for the purge).
 */
export function siteDownloadsOf(
  doc: SiteDocumentV2,
  opts: { shown?: boolean } = {},
): SiteDownloadFile[] {
  const seen = new Map<string, SiteDownloadFile>();
  for (const p of Array.isArray(doc?.pages) ? doc.pages : []) {
    if (opts.shown && p.hidden) continue;
    for (const s of Array.isArray(p.sections) ? p.sections : []) {
      if (opts.shown && s.hidden) continue;
      if (s.kind === "download" && s.file && isSiteDownloadKey(s.file.key) && !seen.has(s.file.key))
        seen.set(s.file.key, s.file);
    }
  }
  return [...seen.values()];
}

/**
 * The share picture keys a document names (pure): the whole site's and each page's, once per key,
 * in document order. `shown` skips hidden pages (what a visitor could see); without it every
 * stored key counts (for the purge and the publish check).
 */
export function siteShareImageKeys(doc: SiteDocumentV2, opts: { shown?: boolean } = {}): string[] {
  const seen = new Set<string>();
  const add = (s: SiteSeo | undefined) => {
    if (s && isDocumentImageKey(s.ogImageKey)) seen.add(s.ogImageKey);
  };
  add(doc?.seo);
  for (const p of Array.isArray(doc?.pages) ? doc.pages : []) {
    if (opts.shown && p.hidden) continue;
    add(p.seo);
  }
  return [...seen];
}

/**
 * The picture shape the lookup is asked about for a share picture: nobody in it, which is the only
 * kind the publish check lets through (the service still applies the strictest declaration it knows).
 */
export const shareImageAsPicture = (key: string): SiteImage => {
  const img: SiteImage = { key, alt: {}, people: "none" };
  SHARE_PICTURES.add(img);
  return img;
};

const SHARE_PICTURES = new WeakSet<object>();

/**
 * True for a picture made by `shareImageAsPicture`: the lookup asked about a share picture, which
 * is public only when the strictest declaration the service knows says nobody is in it (a picture
 * that a section declares as athletes can still show there, never as a share card).
 */
export const isShareImagePicture = (img: object): boolean => SHARE_PICTURES.has(img);

/**
 * A seo block as it may leave the API: its public fields by name, and the share picture key only
 * once the service vouches the picture is public now (a removed or withdrawn one just drops, and
 * the renderer falls back to the address, the logo or the generated card).
 */
function publicSeo(s: SiteSeo, lookup: SiteImageLookup): SiteSeo {
  const out = only(s, ["title", "description", "ogImage", "noIndex"]);
  if (isDocumentImageKey(s.ogImageKey) && lookup(shareImageAsPicture(s.ogImageKey)))
    out.ogImageKey = s.ogImageKey;
  return out;
}

function only<T extends object>(o: T, keys: readonly string[]): T {
  const out: Record<string, unknown> = {};
  for (const k of keys)
    if ((o as Record<string, unknown>)[k] !== undefined) out[k] = (o as Record<string, unknown>)[k];
  return out as T;
}

const validInstant = (v: unknown): string | null =>
  typeof v === "string" && INSTANT.test(v) ? v : null;

/**
 * The document as it may leave the API: hidden pages and sections dropped, a hidden announcement
 * dropped, and only whitelisted keys kept, so every choice of an internal record (`items` of the
 * live sections, refs and labels) and anything unknown in the stored JSON stays behind.
 * The live content of those sections comes from `GET /sites/data`. Unknown section kinds are
 * dropped (never guessed). Pictures: only those `images` vouches for (size known, may be public
 * now); without a lookup none leaves. Reviews: only those with a recorded permission, without it.
 */
export function publicSiteView(
  doc: SiteDocumentV2,
  images: SiteImageLookup = NO_IMAGES,
  extras: SitePublicExtras = {},
): PublicSiteDocument {
  const a = doc.announcement;
  return {
    schema: 2,
    defaultLocale: doc.defaultLocale,
    locales: doc.locales,
    design: {
      preset: doc.design.preset,
      mode: doc.design.mode,
      ...(isSiteTypePairing(doc.design.type) ? { type: doc.design.type } : {}),
      visitorThemeSwitch: visitorThemeSwitchOn(doc.design),
    },
    announcement:
      a && !a.hidden && (extras.announcementAlways || announcementState(a, extras.now) === "live")
        ? {
            text: a.text,
            link: cleanLink(a.link),
            startsAt: validInstant(a.startsAt),
            endsAt: validInstant(a.endsAt),
            ...(a.offerRef && extras.offers?.has(a.offerRef)
              ? { offer: extras.offers.get(a.offerRef)! }
              : {}),
          }
        : null,
    header: {
      links: doc.header.links.map((l) => cleanLink(l)!),
      button: cleanLink(doc.header.button),
    },
    footer: {
      links: doc.footer.links.map((l) => cleanLink(l)!),
      ...(doc.footer.tagline ? { tagline: doc.footer.tagline } : {}),
    },
    pages: doc.pages
      .filter((p) => !p.hidden)
      .map((p) => ({
        ...only(p, ["id", "path", "title"]),
        // The page's search fields by name, as the site-level seo: an unknown stored key never
        // reaches the public view (review L4).
        ...(p.seo ? { seo: publicSeo(p.seo, images) } : {}),
        sections: p.sections.flatMap((s) => {
          if (s.hidden || !Object.hasOwn(PUBLIC_KEYS, s.kind)) return [];
          const c = cleanSection(s, images, extras);
          return c ? [c] : [];
        }),
      })),
    seo: {
      ...publicSeo(doc.seo ?? {}, images),
      // Public by nature (it is in the page source); only a well-formed code leaves.
      ...(doc.seo?.googleVerification &&
      googleVerificationProblem(doc.seo.googleVerification) === null
        ? { googleVerification: doc.seo.googleVerification }
        : {}),
    },
    ...publicGenerated(doc.generated),
    ...(extras.app ? { app: extras.app } : {}),
  };
}

/** The generated-pages switches by name, booleans only (an unknown stored key never leaves). */
function publicGenerated(g: SiteGenerated | null | undefined): { generated?: SiteGenerated } {
  if (!g || typeof g !== "object") return {};
  const out: SiteGenerated = {};
  for (const k of SITE_GENERATED_KINDS) if (typeof g[k] === "boolean") out[k] = g[k];
  return Object.keys(out).length ? { generated: out } : {};
}

// --- what a publish changes (the Publish dialog's summary) --------------------------------------

/** The site-wide parts of a document, in the order the Publish dialog lists them. */
export type SiteSettingKey =
  | "defaultLocale"
  | "locales"
  | "design"
  | "announcement"
  | "header"
  | "footer"
  | "seo"
  | "generated"
  | "appBanner";
export const SITE_SETTING_KEYS = [
  "defaultLocale",
  "locales",
  "design",
  "announcement",
  "header",
  "footer",
  "seo",
  "generated",
  "appBanner",
] as const satisfies readonly SiteSettingKey[];

export interface SiteChangeList {
  added: string[];
  removed: string[];
  changed: string[];
}

/** Pages and sections by id; settings by name. Empty lists = nothing changed there. */
export interface SiteChanges {
  pages: SiteChangeList;
  sections: SiteChangeList;
  settings: SiteSettingKey[];
}

/**
 * The same JSON whatever order the keys were written in, with `undefined` members dropped (the
 * editor rebuilds objects as it edits, so key order says nothing about content).
 */
function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
}

const sameValue = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** A page without its sections' content: its own fields plus the order of its section ids. */
const pageShell = (p: SitePageV2) => ({
  path: p.path,
  title: p.title,
  hidden: p.hidden ?? false,
  seo: p.seo ?? {},
  order: p.sections.map((s) => s.id),
});

function listChanges<T>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
  same: (a: T, b: T) => boolean,
): SiteChangeList {
  const out: SiteChangeList = { added: [], removed: [], changed: [] };
  for (const [id, b] of after) {
    const a = before.get(id);
    if (a === undefined) out.added.push(id);
    else if (!same(a, b)) out.changed.push(id);
  }
  for (const id of before.keys()) if (!after.has(id)) out.removed.push(id);
  return out;
}

/**
 * What publishing `after` changes against what is live (`before`; null = never published, so
 * every page and section is new and no setting is listed as changed). Pure; ids only, so the
 * caller names things in its own language.
 *
 * - A page is changed when its path, title, hidden flag, SEO or section order differs; a page
 *   whose sections only changed inside is not (those sections are listed instead).
 * - A section is keyed by its id across the whole document: moved to another page = changed,
 *   never removed and added. Hiding one is a change.
 * - Settings are the site-wide parts (`SITE_SETTING_KEYS`).
 */
export function siteChanges(before: SiteDocumentV2 | null, after: SiteDocumentV2): SiteChanges {
  const sectionsOf = (d: SiteDocumentV2 | null) =>
    new Map(
      (d?.pages ?? []).flatMap((p) =>
        p.sections.map((s) => [s.id, { page: p.id, section: s }] as const),
      ),
    );
  const pagesOf = (d: SiteDocumentV2 | null) =>
    new Map((d?.pages ?? []).map((p) => [p.id, pageShell(p)] as const));
  return {
    pages: listChanges(pagesOf(before), pagesOf(after), sameValue),
    sections: listChanges(sectionsOf(before), sectionsOf(after), sameValue),
    settings: before
      ? SITE_SETTING_KEYS.filter((k) => !sameValue(before[k] ?? null, after[k] ?? null))
      : [],
  };
}

/** True when `siteChanges` found nothing to publish. */
export const noSiteChanges = (c: SiteChanges): boolean =>
  [c.pages, c.sections].every((l) => !l.added.length && !l.removed.length && !l.changed.length) &&
  c.settings.length === 0;

/**
 * The public view of a stored document under the safety rules as they are **now** (review F4): a
 * document published under older rules is checked again on every read, and any part that fails
 * is dropped (a section, a page, a menu link, the announcement, the header button, the SEO
 * block). Null when the document as a whole is unusable (schema, language, size): the caller
 * answers the same `not_found` as for a site that doesn't exist. `dropped` names the parts by
 * position only (for a log line; never content).
 */
export function safePublicSiteView(
  doc: SiteDocumentV2,
  images: SiteImageLookup = NO_IMAGES,
  extras: SitePublicExtras = {},
): { view: PublicSiteDocument; dropped: string[] } | null {
  const problems = siteSafetyProblems(doc);
  if (problems.some((p) => /^(schema|language|document|locales|design|pages:)/.test(p)))
    return null;
  const at = (re: RegExp) =>
    new Set(problems.flatMap((p) => (re.exec(p) ? [re.exec(p)!.slice(1).join(".")] : [])));
  const badSections = at(/^pages\[(\d+)\]\.sections\[(\d+)\]/);
  const badPages = new Set(
    problems.flatMap((p) => {
      const m = /^pages\[(\d+)\](?!\.sections\[)/.exec(p);
      return m ? [m[1]!] : [];
    }),
  );
  const badHeader = at(/^header\.links\[(\d+)\]/);
  const badFooter = at(/^footer\.links\[(\d+)\]/);
  const failed = (prefix: string) => problems.some((p) => p.startsWith(prefix));
  const clean: SiteDocumentV2 = {
    ...doc,
    announcement: failed("announcement") ? null : doc.announcement,
    header: {
      links: doc.header.links.filter((_, i) => !badHeader.has(String(i))),
      button: failed("header.button") ? null : doc.header.button,
    },
    footer: {
      links: doc.footer.links.filter((_, i) => !badFooter.has(String(i))),
      ...(doc.footer.tagline && !failed("footer.tagline") ? { tagline: doc.footer.tagline } : {}),
    },
    seo: failed("seo") ? {} : doc.seo,
    generated: failed("generated") ? undefined : doc.generated,
    appBanner: failed("appBanner") ? undefined : doc.appBanner,
    pages: doc.pages.flatMap((p, i) =>
      badPages.has(String(i))
        ? []
        : [{ ...p, sections: p.sections.filter((_, j) => !badSections.has(`${i}.${j}`)) }],
    ),
  };
  const dropped = [
    ...[...badPages].map((i) => `pages[${i}]`),
    ...[...badSections].map((k) => `section ${k}`),
    ...[...badHeader].map((i) => `header.links[${i}]`),
    ...[...badFooter].map((i) => `footer.links[${i}]`),
    ...(failed("announcement") ? ["announcement"] : []),
    ...(failed("header.button") ? ["header.button"] : []),
    ...(failed("seo") ? ["seo"] : []),
    ...(failed("generated") ? ["generated"] : []),
    ...(failed("appBanner") ? ["appBanner"] : []),
  ];
  return { view: publicSiteView(clean, images, extras), dropped };
}
