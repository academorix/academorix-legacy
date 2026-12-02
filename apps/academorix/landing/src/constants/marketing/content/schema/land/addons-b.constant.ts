/**
 * Section types of four add-on pages of the "addons" area: SMS sender name, Branded store app,
 * Video analysis and E-signatures (`/pricing/add-ons/<slug>`; boards `LandAddOn<Name>P1`, `P2` and
 * the three phone parts of `landing-addons-canvas`). Each page has its own hero and its own
 * signature sections; "What you need", "Price by plan", "Questions" and "Related add-ons" are the
 * shared sections of `./addons`. Mirrored field for field in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/addons-b.constant.ts`; drawn by
 * `apps/academorix/landing/src/components/land/sections/addons/<slug>/`.
 *
 * The prices on these pages are never typed: the capsule and the table are written from the price
 * book when the snapshot is built (`docs/land/addons-prices.ts`).
 */
import type { SectionBase } from "../core.constant";
import type { AoHeroBase } from "./addons.constant";

/* ─── SMS sender name ─────────────────────────────────────────────────────────────────────── */

/** One text on the lock screen: first from a number, then from the academy's name. */
export interface AoSmsNotice {
  /** The long number it first shows ("+971 50 123 4567"). */
  number: string;
  /** The name it changes to ("ELITESPORT"). */
  sender: string;
  /** "now", "2m ago". */
  when: string;
  text: string;
}

/** `aoSmsHero` (sms-sender): a night stage, a phone lock screen with four texts that change sender. */
export interface AoSmsHeroSection extends AoHeroBase {
  _type: "aoSmsHero";
  clock: { time: string; date: string };
  notices: AoSmsNotice[];
  /** What the lock screen shows, for people who cannot see it. */
  alt: string;
}

/** One step of the sender-name request. */
export interface AoSmsStep {
  title: string;
  text: string;
  state: "done" | "now" | "todo";
}

/** `aoSmsRequest` (sms-sender): ask for the name, the two providers, the request track. */
export interface AoSmsRequestSection extends SectionBase {
  _type: "aoSmsRequest";
  label: string;
  body: string;
  name: { letters: string; total: number; caption: string; alt: string };
  providers: {
    label: string;
    items: { name: string; note: string; tag?: string; on?: boolean }[];
    note: string;
  };
  track: {
    title: string;
    meta: string;
    status: string;
    /** Three phase words over the five steps (40 / 20 / 40). */
    phases: string[];
    steps: AoSmsStep[];
    alt: string;
  };
  facts: { title: string; text: string }[];
}

/* ─── Branded store app ───────────────────────────────────────────────────────────────────── */

/** `aoStoreHero` (store-app): a lime stage, a home screen where the academy's icon lands, a store page. */
export interface AoStoreHeroSection extends AoHeroBase {
  _type: "aoStoreHero";
  home: {
    time: string;
    /** The name under the academy's own icon ("Elite Sports"). */
    own: string;
    /** The other icons, in reading order; the academy's icon lands after the fifth. */
    apps: { label: string; icon: string }[];
    dock: string[];
  };
  listing: {
    preview: string;
    name: string;
    by: string;
    line: string;
    get: string;
    facts: { label: string; value: string }[];
    shots: { title: string; kind: "today" | "fees" | "news"; amount?: string }[];
    text: string;
  };
  alt: string;
  listingAlt: string;
}

/** One step of "Where it stands". */
export interface AoStoreStep {
  title: string;
  text: string;
  chip: string;
  state: "done" | "now" | "next";
}

/** `aoStoreStands` (store-app): five steps and no dates, for an example academy. */
export interface AoStoreStandsSection extends SectionBase {
  _type: "aoStoreStands";
  label: string;
  example: string;
  steps: AoStoreStep[];
  notes: string[];
  alt: string;
}

/** One language of the store listing. */
export interface AoStoreText {
  lang: "en" | "ar";
  dir: "ltr" | "rtl";
  chip: string;
  name: string;
  sub: string;
  fields: { label: string; value: string }[];
}

/** `aoStoreListing` (store-app): the store texts in two languages side by side, on a night stage. */
export interface AoStoreListingSection extends SectionBase {
  _type: "aoStoreListing";
  label: string;
  body: string;
  texts: AoStoreText[];
}

/* ─── Video analysis ──────────────────────────────────────────────────────────────────────── */

/** `aoVideoHero` (video-analysis): a night pitch, tracked dots run one play, a panel counts. */
export interface AoVideoHeroSection extends AoHeroBase {
  _type: "aoVideoHero";
  hud: {
    label: string;
    tag: string;
    match: string;
    stats: { label: string; value: string; unit?: string }[];
    note: string;
  };
  /** The three events that pop in after the play: Sprint, Press, Shot. */
  events: { label: string; kind: "sprint" | "press" | "shot" }[];
  alt: string;
}

/** One marker on a timeline lane. */
export interface AoVideoMark {
  /** "6:20". */
  at: string;
  /** Position along the footage, 0 to 100. */
  pct: number;
  /** Confirmed by a coach, or waiting for one. */
  state: "ok" | "wait";
  selected?: boolean;
}

/** `aoVideoCheck` (video-analysis): the clip timeline, a Football / Basketball tab, three approval steps. */
export interface AoVideoCheckSection extends SectionBase {
  _type: "aoVideoCheck";
  label: string;
  body: string;
  card: {
    title: string;
    meta: string;
    sportsLabel: string;
    sports: { key: "football" | "basketball"; tab: string }[];
    /** Minute labels along the ruler and where they sit (0 to 100). */
    ruler: { label: string; pct: number }[];
    lanes: {
      label: string;
      kind: "footage" | "shots" | "sprints" | "press";
      marks: AoVideoMark[];
    }[];
    legend: { ok: string; wait: string };
    selected: { title: string; football: string; basketball: string };
    steps: {
      title: { football: string; basketball: string };
      text?: string;
      found?: string;
      shirts?: { n: string; state: "on" | "q" | "off" }[];
      shirtsNote?: string;
      /** `initials` is not drawn (the coach shows their cast character); kept for stored content. */
      coach?: { initials?: string; name: string; role: string };
      /**
       * The drawn button of the step ("Confirm 3 players"): a picture of the console, never an
       * action of the page (named `press`, not `action`, so no sweep reads it as an offer).
       */
      press?: string;
      card?: { title: string; tag: string; rows: { label: string; value: string }[] };
      foot?: string;
    }[];
    alt: string;
  };
}

/** One column of "Upload and share": words, points and a live console frame. */
export interface AoVideoColumn {
  label: string;
  title: string;
  titleMark?: string;
  body: string;
  points: string[];
  shot: {
    src: string;
    width: number;
    height: number;
    alt: string;
    caption: string;
    /** The same screen drawn narrow for a phone (the phone boards draw their own). */
    phone?: { src: string; width: number; height: number };
  };
}

/** `aoVideoShare` (video-analysis): the lime stage with Upload and Share side by side. */
export interface AoVideoShareSection extends SectionBase {
  _type: "aoVideoShare";
  label: string;
  columns: AoVideoColumn[];
}

/* ─── E-signatures ────────────────────────────────────────────────────────────────────────── */

/** `aoSignHero` (e-signatures): a warm paper stage, one waiver that signs itself and locks. */
export interface AoSignHeroSection extends AoHeroBase {
  _type: "aoSignHero";
  doc: {
    academy: string;
    kind: string;
    title: string;
    body: string;
    agree: string;
    signedBy: string;
    fingerprintLabel: string;
    fingerprint: string;
    seal: { title: string; when: string; locked: string };
  };
  alt: string;
}

/** `aoSignRecord` (e-signatures): the audit trail as a thread, beside the form as a guardian sees it. */
export interface AoSignRecordSection extends SectionBase {
  _type: "aoSignRecord";
  label: string;
  body: string;
  thread: { step: string; when: string; text: string; value?: string }[];
  threadAlt: string;
  form: {
    caption: string;
    academy: string;
    deadline: string;
    status: string;
    title: string;
    body: string;
    agree: string;
    nameLabel: string;
    name: string;
    drawLabel: string;
    sign: string;
    decline: string;
    note: string;
    alt: string;
  };
}

export type LandAddOnsBSection =
  | AoSmsHeroSection
  | AoSmsRequestSection
  | AoStoreHeroSection
  | AoStoreStandsSection
  | AoStoreListingSection
  | AoVideoHeroSection
  | AoVideoCheckSection
  | AoVideoShareSection
  | AoSignHeroSection
  | AoSignRecordSection;
