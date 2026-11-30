/**
 * New section types of the "safety" area of the 2026-11 redesign (`/safety`, boards
 * LandSafetyPageP1 to P4, canvas v43). Each is `{ _type, _key, ...fields }` extending
 * `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/safety.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/safety/`.
 *
 * The page keeps the earlier `ratioGuard`, `autonomyLadder` and `dataProtection` types (they still
 * match the boards); the hero and the rows with a screen are these types, because the boards now
 * draw a zoomed phone with one element lifted in front of it (PAGE-TYPES section 7 item 6).
 */
import type { Cta, SectionBase } from "../core.constant";
import type { ProductShot } from "../land.constant";
import type { SafetyPoint } from "../safety.constant";

/** One step of the session a guardian follows in the hero ("15:24 · Arrived"). */
export interface SafetyHeroStep {
  time: string;
  label: string;
  detail: string;
}

/**
 * `safetyHero` — the night hero of `/safety`: the title, a badge, the actions and the line that
 * safety is in every plan, beside the family app's pickup code (the zoomed phone with the code
 * lifted in front), then one session as a guardian follows it.
 */
export interface SafetyHeroSection extends SectionBase {
  _type: "safetyHero";
  title: string;
  body: string;
  /** The chip beside the eyebrow ("Built in, not bolted on"). */
  badge?: string;
  /** The board's ghost button and quiet link; the page's one lime action is the closing band's. */
  ctas?: Cta[];
  /** One line under the actions ("In every plan. …"). */
  note?: string;
  /** The zoomed phone (`crop` on the shot). */
  shot: ProductShot;
  /** The element lifted in front of the phone (`frame: "stage"`). */
  lift?: ProductShot;
  /** How wide the lifted element is drawn on desktop, in px (the board's width). */
  liftWidth?: number;
  /** The small heading over the steps ("One session, as a guardian follows it"). */
  stepsLabel?: string;
  steps: SafetyHeroStep[];
  /** Honesty line under the steps ("Illustrative example: the times are made up."). */
  caption?: string;
}

/** A numbered step of a flow drawn under a row's points (the concern: raised, routed, opened). */
export interface SafetyFlowStep {
  title: string;
  body: string;
}

/**
 * `safetyRow` — one feature of the page: eyebrow, title, lede and proof points beside a screen.
 * A phone screen is the zoomed phone with `lift` in front of it; a console screen sits in its
 * tray, cut where the board cuts it (`flush` on the shot). `flip` puts the screen on the
 * reading-start side on wide screens.
 */
export interface SafetyRowSection extends SectionBase {
  _type: "safetyRow";
  title: string;
  points: SafetyPoint[];
  shot: ProductShot;
  /** The same screen composed for a phone (one column), drawn instead of `shot` below 768 px. */
  phoneShot?: ProductShot;
  /** How wide the screen is drawn on desktop, in px (the board's width); it narrows with its column. */
  shotWidth?: number;
  /** The element lifted in front of a zoomed phone. */
  lift?: ProductShot;
  /** How wide the lifted element is drawn on desktop, in px (the board's width). */
  liftWidth?: number;
  flip?: boolean;
  /** A numbered flow under the points. */
  flow?: SafetyFlowStep[];
}

/** `safetyChecks` — words on the start side and a list of ticks on the end side (Incidents). */
export interface SafetyChecksSection extends SectionBase {
  _type: "safetyChecks";
  title: string;
  checks: string[];
}

/** `safetyQuestions` — the page's questions in two columns, with FAQPage JSON-LD when asked. */
export interface SafetyQuestionsSection extends SectionBase {
  _type: "safetyQuestions";
  title: string;
  items: { q: string; a: string }[];
  structuredData?: boolean;
}

/** `safetyNext` — the previous / next cards of the page's sibling group, above the closing band. */
export interface SafetyNextSection extends SectionBase {
  _type: "safetyNext";
}

export type LandSafetySection =
  | SafetyHeroSection
  | SafetyRowSection
  | SafetyChecksSection
  | SafetyQuestionsSection
  | SafetyNextSection;
