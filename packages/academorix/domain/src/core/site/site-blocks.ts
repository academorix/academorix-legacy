// ───────────── academy website: the wave 3f section kinds (canvas EditorLibrary, EditorEmbedBlocks, EditorApp) ─────────────
//
// Sections the library offers beyond the first sets:
//
//   video      a YouTube or Vimeo link, drawn by us as its picture with a play mark; it plays on
//              the service, in a new tab (nothing loads from the service until pressed)
//   download   a PDF from the academy's files (purpose `site_download`), served same-origin
//   map        a button that opens a place in the visitor's maps app (a link, never a map frame)
//   social     a link card to one post, with its picture
//   openday    the next open day: a date, a heading, a line and up to two buttons
//   partners   logos of organisations the academy works with (pictures that show no people)
//   form       one of the academy's public forms placed as a section (trial, register, enquiry)
//   app        "Get the app": the academy's own store app (branded app add-on) or the Academorix
//              app with the academy chosen
//
// The link blocks (video, download, map, social) are links only: no embed code, no outside
// script or frame ever runs on an academy's site (`embedLinkProblem`, site-extras.ts). The
// picture of a video or post is copied server-side by marketing into the academy's own site
// pictures (stored in the UAE, never hotlinked) and kept in the section as a `SiteImage` like
// any other, so the photo rule, the public lookup and the purge apply unchanged.
//
// Pure: no I/O.

import type { SiteLink, SitePictogram, SiteText } from "./site";
import type { PublicSiteImage, SiteImage } from "./site-image";
import type { SiteFormKind } from "./site-forms";
import type { SiteChoice, SiteSectionBase } from "./site-v2";

// --- video, social: a link with its copied picture ---------------------------------------------

/** The video services a video block accepts (spelled out for Encore). */
export type SiteVideoService = "youtube" | "vimeo";

/** The social services a post card accepts. */
export type SiteSocialService = "instagram" | "facebook" | "x" | "tiktok" | "linkedin";
export const SITE_SOCIAL_SERVICES = [
  "instagram",
  "facebook",
  "x",
  "tiktok",
  "linkedin",
] as const satisfies readonly SiteSocialService[];

/** The maps services a map button opens. */
export type SiteMapService = "google" | "apple" | "osm";

/** Video (canvas EditorEmbedBlocks): the video's own link and the picture copied from it. */
export interface SiteVideoSection extends SiteSectionBase {
  kind: "video";
  /** "Winter camp 2025 in two minutes" (≤ `SITE_BLOCK_LIMITS.blockTitle`). */
  title?: SiteText;
  /** The YouTube or Vimeo link, https only; never embed code. */
  url: string;
  /**
   * The video's picture, copied by marketing into this site's pictures (`img_…`), with its
   * description and who is in it (the editor's declaration). None: the site draws the brand
   * illustration with the play mark.
   */
  image?: SiteImage | null;
}

/** Social post (canvas EditorEmbedBlocks): a link card to one post. */
export interface SiteSocialSection extends SiteSectionBase {
  kind: "social";
  title?: SiteText;
  /** The academy's own words under the card (≤ `SITE_BLOCK_LIMITS.caption`). */
  caption?: SiteText;
  /** The link to one post (Instagram, Facebook, X, TikTok, LinkedIn), https only. */
  url: string;
  /** The post's picture, copied like a video's. */
  image?: SiteImage | null;
}

/**
 * Whether a post link still answers (canvas EditorEmbedBlocks "When the post is gone"): marketing
 * re-reads each live post link from the server now and then and records `gone` when the service
 * says the post no longer exists (not found or gone, never a timeout). The editor shows it on the
 * section; the public card says "This post is no longer available on <service>" and keeps the title.
 */
export type SiteSocialPostState = "ok" | "gone";

/** A PDF the academy chose from its files for a download section. */
export interface SiteDownloadFile {
  /** Opaque per site (`dl_…`): names the stored file; the public sees only this key. */
  key: string;
  /** The file name the visitor saves ("winter-camp-timetable.pdf"). */
  name: string;
}

/** Download (canvas EditorEmbedBlocks): "A PDF from your files, like a camp timetable." */
export interface SiteDownloadSection extends SiteSectionBase {
  kind: "download";
  /** The link's words ("Winter camp timetable"). */
  title: SiteText;
  body?: SiteText;
  /** The button's words ("Download the timetable", ≤ `SITE_BLOCK_LIMITS.downloadLabel`); none = the site's own. */
  label?: SiteText;
  file?: SiteDownloadFile | null;
}

/** Map link (canvas EditorEmbedBlocks): a button that opens the place in the visitor's maps app. */
export interface SiteMapSection extends SiteSectionBase {
  kind: "map";
  title?: SiteText;
  body?: SiteText;
  /** The place, in the academy's words ("Downtown Sports Park, north gate"). */
  place?: SiteText;
  /** The button's words; none = the site's own "Open in maps". */
  label?: SiteText;
  /** A Google Maps, Apple Maps or OpenStreetMap link, https only. */
  url: string;
}

// --- open day, partners -----------------------------------------------------------------------

/**
 * Open day banner (canvas EditorSectionOpenDay, SiteEvents): the next open day with its place and
 * its buttons. The day, the times and the show window are Dubai wall-clock time (UTC+4, the
 * editor says so); the site says the day, the hours and the place itself.
 */
export interface SiteOpenDaySection extends SiteSectionBase {
  kind: "openday";
  /** The day, `YYYY-MM-DD` in the academy's zone: the eyebrow says it; the day after, it is gone. */
  date: string;
  /** When it starts and ends that day, `HH:MM` (24 hours). Either may be left out; the end is after the start. */
  startTime?: string | null;
  endTime?: string | null;
  /** "Come and try a session at our open day" (≤ `SITE_BLOCK_LIMITS.openDayTitle`). */
  title: SiteText;
  /** Older sites: "09:00 to 13:00 at Downtown Sports Park. Meet the coaches and see the groups." */
  body?: SiteText;
  /**
   * The place: one of the academy's branches (`scp_…`), with the name and the address the academy
   * typed for it (the editor's "Place" row). None: no place line.
   */
  branch?: SiteChoice | null;
  /** The main button ("Book a free place"); its target is a page of the site or an address. */
  cta?: SiteLink | null;
  /** A second, quieter button ("See the plan for the day"). */
  secondary?: SiteLink | null;
  /** The banner shows from this instant (ISO, UTC); none = now. Dubai time in the editor. */
  showFrom?: string | null;
  /** and until this instant; none = until the end of the day. */
  showUntil?: string | null;
}

/** An open day as the public sees it: the place's words, never the branch record. */
export interface PublicOpenDaySection extends SiteSectionBase {
  kind: "openday";
  date: string;
  startTime?: string | null;
  endTime?: string | null;
  title: SiteText;
  body?: SiteText;
  place?: { label: SiteText; address?: SiteText } | null;
  cta?: SiteLink | null;
  secondary?: SiteLink | null;
  showFrom?: string | null;
  showUntil?: string | null;
}

/**
 * Which column a partner sat in on the page. The EditorSectionPartners board has no such choice
 * (one list of partners); stored documents may still carry it and the site shows it, but the
 * editor no longer offers it and a new save does not need it.
 */
export type SitePartnerGroup = "accreditation" | "partner";
export const SITE_PARTNER_GROUPS = [
  "accreditation",
  "partner",
] as const satisfies readonly SitePartnerGroup[];

/** One organisation: its name (also the logo's alt text), its logo and an optional link. */
export interface SitePartnerItem {
  name: SiteText;
  /** The logo, uploaded as a site picture that declares no people. None: the name in a frame. */
  logo?: SiteImage | null;
  /** The organisation's own site, https only. */
  href?: string | null;
  /** Default "partner". */
  group?: SitePartnerGroup;
  /**
   * The mark drawn on the partner's tile when there is no logo (canvas EditorSectionPartners): a
   * name of the brand pictogram set, never an upload. None: the site's award mark.
   */
  icon?: SitePictogram | null;
}

/**
 * Partners (canvas EditorSectionPartners, SiteSectionsText): at most 12, each with a name, a
 * logo and an optional link, under an optional title. The board has no intro: `intro` is kept for
 * documents saved before and still shows, but the editor does not write it.
 */
export interface SitePartnersSection extends SiteSectionBase {
  kind: "partners";
  title?: SiteText;
  intro?: SiteText;
  items: SitePartnerItem[];
}

export interface PublicPartnerItem {
  name: SiteText;
  logo?: PublicSiteImage | null;
  href?: string | null;
  group?: SitePartnerGroup;
  icon?: SitePictogram | null;
}

// --- forms, app -------------------------------------------------------------------------------

/**
 * A public form placed as a section (canvas EditorSectionForm "Get in touch"): the free trial
 * form (requests land in Enrolment), the academy's registration form, or the enquiry form. The
 * form itself is the one the trial / register pages and the widgets use (site-forms.ts); only
 * the words above and after, the branch and the programmes are the section's own.
 */
export interface SiteFormSection extends SiteSectionBase {
  kind: "form";
  variant: SiteFormKind;
  title?: SiteText;
  /** "Words above the form" (≤ `SITE_BLOCK_LIMITS.formWords`). */
  intro?: SiteText;
  /** "Words after sending": what families read once the request is in (≤ `SITE_BLOCK_LIMITS.formWords`). */
  doneText?: SiteText;
  /** The branch the form is for (`scp_…`); none = all branches. */
  branch?: SiteChoice | null;
  /**
   * The programmes a family can pick (`tea_…`); none (absent or null) = every programme the site
   * shows. An empty list is "none ticked" and refused ("Tick at least one programme").
   */
  programmes?: SiteChoice[] | null;
}

/**
 * A form section as the public sees it: the words and the kind. The branch and the programmes the
 * academy named leave through the live payload (`SiteLiveData.forms`) as per-site keys, never as
 * records.
 */
export interface PublicFormSection extends SiteSectionBase {
  kind: "form";
  variant: SiteFormKind;
  title?: SiteText;
  intro?: SiteText;
  doneText?: SiteText;
}

/** App download (canvas SiteGetApp): the store badges, and a QR code on computers. */
export interface SiteAppSection extends SiteSectionBase {
  kind: "app";
  /** The section's heading (required to publish: canvas EditorSectionAppDownload "Add a title"). */
  title?: SiteText;
  /** The short line under it (≤ `SITE_BLOCK_LIMITS.appIntro`). */
  intro?: SiteText;
  /**
   * What the section offers, each on unless switched off (canvas EditorSectionAppDownload "App
   * Store badge", "Google Play badge", "QR code on computers"). At least one must be on to publish.
   */
  appStore?: boolean;
  googlePlay?: boolean;
  qr?: boolean;
}

/** The app section's three switches (pure): on unless the section switched one off. */
export const SITE_APP_SECTION_SWITCHES = [
  "appStore",
  "googlePlay",
  "qr",
] as const satisfies readonly (keyof SiteAppSection)[];
export type SiteAppSectionSwitch = (typeof SITE_APP_SECTION_SWITCHES)[number];

export const siteAppSectionOn = (
  s: Pick<SiteAppSection, SiteAppSectionSwitch>,
  which: SiteAppSectionSwitch,
): boolean => (typeof s[which] === "boolean" ? s[which]! : true);

/**
 * Where the site offers the app (canvas EditorApp "App"), each on unless switched off:
 *   phones  the app banner on phones (Safari shows Apple's own; elsewhere the site's)
 *   done    "Your next step, get the app" on the done pages and in the email
 *   page    the app page at /app
 */
export interface SiteAppBanner {
  phones?: boolean;
  done?: boolean;
  page?: boolean;
}
export type SiteAppPlace = keyof SiteAppBanner;
export const SITE_APP_PLACES = [
  "phones",
  "done",
  "page",
] as const satisfies readonly SiteAppPlace[];

/** Whether the site offers the app at `place` (pure): on unless the document switched it off. */
export const siteAppOn = (
  doc: { appBanner?: SiteAppBanner | null } | null | undefined,
  place: SiteAppPlace,
): boolean => {
  const v = doc?.appBanner?.[place];
  return typeof v === "boolean" ? v : true;
};

/**
 * The branded app add-on's state (canvas EditorApp, EditorSectionAppDownload): not taken, in the
 * stores' review, live, or `ended` (it was live, the add-on stopped: the site promotes the Academorix
 * app by itself and the editor says "Add-on ended").
 */
export type SiteBrandedAppStatus = "none" | "in_review" | "live" | "ended";

/** What the editor's App settings show of the branded store app add-on. */
export interface SiteBrandedApp {
  status: SiteBrandedAppStatus;
  /** The app's name in the stores ("Elite Sports"); null when not taken. */
  name: string | null;
  /** Apple's numeric app id (`6740112358`); null until approved. */
  appStoreId: string | null;
  /** Google Play package (`com.elitesports.family`); null until approved. */
  playPackage: string | null;
  /** When the add-on became active (ISO instant); null when not taken. */
  since: string | null;
  /** `ended`: when the add-on stopped (ISO instant); null otherwise. */
  endedAt: string | null;
}

/** The Academorix family app (apps/academorix/mobile app.json, eas.json submit). */
export const ACADEMORIX_APP = {
  name: "Academorix",
  appStoreId: "6818081943",
  playPackage: "app.academorix.mobile",
} as const;

/**
 * The app a public site promotes (in `PublicSiteDocument.app`): the academy's own app once it is
 * live in both stores, else the Academorix app with the academy chosen (`academy` = the site's
 * slug, for `academorix.com/app?academy=<slug>`). The switches are resolved (defaults applied).
 */
export interface PublicSiteApp {
  which: "own" | "academorix";
  name: string;
  appStoreId: string;
  playPackage: string;
  /** The academy's slug when the Academorix app is promoted; null for the academy's own app. */
  academy: string | null;
  phones: boolean;
  done: boolean;
  page: boolean;
}

/** The app a site promotes, from the add-on's state (pure). */
export function sitePromotedApp(
  addOn: SiteBrandedApp | null | undefined,
  doc: { appBanner?: SiteAppBanner | null },
  slug: string | null,
): PublicSiteApp {
  const own = addOn?.status === "live" && !!addOn.name && !!addOn.appStoreId && !!addOn.playPackage;
  return {
    which: own ? "own" : "academorix",
    name: own ? addOn!.name! : ACADEMORIX_APP.name,
    appStoreId: own ? addOn!.appStoreId! : ACADEMORIX_APP.appStoreId,
    playPackage: own ? addOn!.playPackage! : ACADEMORIX_APP.playPackage,
    academy: own ? null : slug,
    phones: siteAppOn(doc, "phones"),
    done: siteAppOn(doc, "done"),
    page: siteAppOn(doc, "page"),
  };
}

// --- limits and checks ------------------------------------------------------------------------

export const SITE_BLOCK_LIMITS = {
  /** A link block's title (canvas: "31 / 80"). */
  blockTitle: 80,
  caption: 300,
  partnerItems: 12,
  /** A partner's name (canvas EditorSectionPartners: "14 / 60"), and the section's title. */
  partnerName: 60,
  partnerTitle: 60,
  /** An open day's title (canvas EditorSectionOpenDay: "38 / 80"). */
  openDayTitle: 80,
  /** A form section's words above and after sending (canvas EditorSectionForm: "65 / 300"). */
  formWords: 300,
  /** Programmes a form section can name. */
  formProgrammes: 24,
  /** A download button's words (canvas EditorEmbedBlocks "Button words 21 / 40"). */
  downloadLabel: 40,
  /** The app section's short line (the editor's own limit; the board's 160 is a sample). */
  appIntro: 240,
  /** A download's file name. */
  fileName: 120,
  /** A download's PDF, in bytes. */
  downloadBytes: 20 * 1024 * 1024,
} as const;

/** A download's key: `dl_` + 16 URL-safe characters. */
export const SITE_DOWNLOAD_KEY = /^dl_[A-Za-z0-9_-]{8,40}$/;
export const isSiteDownloadKey = (v: unknown): v is string =>
  typeof v === "string" && SITE_DOWNLOAD_KEY.test(v);

/** A file name a visitor may save: a few safe characters, ending `.pdf`. */
export const isSiteDownloadName = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length <= SITE_BLOCK_LIMITS.fileName &&
  /^[\p{L}\p{N}][\p{L}\p{N} ._()-]*\.pdf$/iu.test(v);

/** `YYYY-MM-DD` that is a real day. */
export function isSiteDay(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCDate() === Number(m[3]);
}

/**
 * Whether an open day is over (pure): `today` is the academy's wall-clock day (`YYYY-MM-DD`). The
 * banner shows through its day and is gone the day after (canvas SiteEvents).
 */
export const openDayPast = (date: string, today: string): boolean =>
  isSiteDay(date) && isSiteDay(today) && date < today;

/** The social service a post link belongs to, or null (pure). */
export function socialService(input: string): SiteSocialService | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  if (host === "instagram.com") return "instagram";
  if (host === "facebook.com") return "facebook";
  if (host === "x.com" || host === "twitter.com") return "x";
  if (host === "tiktok.com") return "tiktok";
  if (host === "linkedin.com") return "linkedin";
  return null;
}

/** The maps service a map link opens, or null (pure). */
export function mapService(input: string): SiteMapService | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "");
  if (host === "maps.apple.com") return "apple";
  if (host === "openstreetmap.org") return "osm";
  if (
    host === "maps.app.goo.gl" ||
    host === "goo.gl" ||
    host === "google.com" ||
    host === "maps.google.com"
  )
    return "google";
  return null;
}

// --- public shapes ----------------------------------------------------------------------------

export interface PublicVideoSection extends SiteSectionBase {
  kind: "video";
  title?: SiteText;
  url: string;
  /** Read from the link, for "Plays on YouTube". */
  service: SiteVideoService;
  image?: PublicSiteImage | null;
}

export interface PublicSocialSection extends SiteSectionBase {
  kind: "social";
  title?: SiteText;
  caption?: SiteText;
  url: string;
  service: SiteSocialService;
  image?: PublicSiteImage | null;
  /** True when the post no longer exists on its service (`SiteSocialPostState`); absent = fine. */
  gone?: boolean;
}

/** A download as the public sees it: the key for `/sites/download/<key>`, its name and size. */
export interface PublicSiteDownload {
  key: string;
  name: string;
  bytes: number;
}

export interface PublicDownloadSection extends SiteSectionBase {
  kind: "download";
  title: SiteText;
  body?: SiteText;
  label?: SiteText;
  /** Null when the file is not ready (still being checked) or was removed. */
  file: PublicSiteDownload | null;
}

export interface PublicMapSection extends SiteSectionBase {
  kind: "map";
  title?: SiteText;
  body?: SiteText;
  place?: SiteText;
  label?: SiteText;
  url: string;
  service: SiteMapService;
}

export interface PublicPartnersSection extends SiteSectionBase {
  kind: "partners";
  title?: SiteText;
  intro?: SiteText;
  items: PublicPartnerItem[];
}

/**
 * What the owning service knows of a download now (marketing's site downloads): its size when it
 * may be public (stored, a clean PDF), else null. Without a lookup no file leaves (fail closed).
 */
export type SiteDownloadLookup = (file: SiteDownloadFile) => { bytes: number } | null;
