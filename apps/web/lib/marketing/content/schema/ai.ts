/**
 * Academorix Engine (AI) sections. Everything here is marketed as "Coming soon": no AI is live,
 * and every surface says so. Plain serialisable data only — the engine illustration is coded
 * (inline SVG) and picks which part to light from `illustrationStep`.
 */
import type { IconKey } from "./icons";
import type { Cta, LinkRef, SectionBase } from "./core";

/** One numbered row of a phase's specification (`1.1`, `1.2` …). */
export interface AiEngineSpec {
  /** Row number, e.g. "1.1". */
  code: string;
  text: string;
}

/** One phase of the engine, data in → data out. */
export interface AiEnginePhase {
  /** Short index label, e.g. "Collect the signals". */
  label: string;
  title: string;
  body: string;
  specs: AiEngineSpec[];
  /**
   * Which part of the engine illustration lights up: 1 signals · 2 context · 3 weighting ·
   * 4 drafting · 5 checks · 6 learning loop · 7 safety shell · 8 everything (the FAQ phase).
   */
  illustrationStep: number;
  /** Render the section's FAQ entries inside this phase's card (the last phase). */
  showFaqs?: boolean;
}

/** One "data out" card. */
export interface AiEngineOutput {
  title: string;
  body: string;
  icon: IconKey;
  /** e.g. "Coming soon". */
  badge: string;
}

/**
 * `aiEngine` — the whole "Academorix Engine" page body: hero (`title`, `titleMark`, `lede`,
 * `specBadge`, `ctas`), the sticky scroll-driven engine (`phases`, `faqs`) and the "data out"
 * cards (`outputs`).
 */
export interface AiEngineSection extends SectionBase {
  _type: "aiEngine";
  title: string;
  /** The small spec badge in the hero, e.g. "Academorix Engine · Coming soon". */
  specBadge: string;
  ctas: Cta[];
  /** In-page anchor of the engine block (the hero's "See how it works" target). */
  engineAnchor: string;
  engineEyebrow: string;
  engineTitle: string;
  engineTitleMark?: string;
  engineLede?: string;
  /** Accessible name of the phase index. */
  indexLabel: string;
  /** Prefix of the card label: "Phase" → "■ PHASE 1". */
  phaseLabel: string;
  /** Heading above the numbered spec rows. */
  specsLabel: string;
  /** Illustration labels: where data enters and leaves the engine. */
  dataInLabel: string;
  dataOutLabel: string;
  /** Text alternative for the (decorative, animated) engine illustration. */
  illustrationLabel: string;
  phases: AiEnginePhase[];
  faqs: { q: string; a: string }[];
  outputsAnchor: string;
  outputsEyebrow: string;
  outputsTitle: string;
  outputsTitleMark?: string;
  outputsLede?: string;
  outputs: AiEngineOutput[];
  /** Honesty note, e.g. "Illustrative. Nothing here is live yet." */
  note: string;
}

/** `aiWaitlist` — "Join the waitlist" form, posted to `/api/forms/waitlist`. */
export interface AiWaitlistSection extends SectionBase {
  _type: "aiWaitlist";
  title: string;
  body: string;
  /** Points shown beside the form. */
  points: string[];
  roles: { id: string; label: string }[];
  assistants: { id: string; label: string }[];
  consentLabel: string;
  submitLabel: string;
}

/** `aiTeaser` — compact home-page teaser that links to `/ai`. */
export interface AiTeaserSection extends SectionBase {
  _type: "aiTeaser";
  /** Badge, e.g. "New". */
  badge: string;
  /** Status word beside the badge, e.g. "Coming soon". */
  status: string;
  title: string;
  /** One-line engine summary. */
  summary: string;
  assistants: { name: string; line: string; icon: IconKey }[];
  link: LinkRef;
}

export type AiSection = AiEngineSection | AiWaitlistSection | AiTeaserSection;
