/**
 * New section types of the "ai" area of the 2026-11 redesign (`/ai`, Academorix AI, boards
 * LandAIPageP1 to P3, canvas v43). Each is `{ _type, _key, ...fields }` extending `SectionBase`;
 * mirrored field for field in `apps/studio/schemaTypes/sections/land/ai.ts` and drawn by
 * `apps/web/components/land/sections/ai/`.
 *
 * Numbers are never typed: the document builds every figure (credits, video hours, prices, packs,
 * trial days) from the price book in `@academorix/domain`.
 */
import type { Cta, LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { ProductShot, ShipStatus } from "../land";

/**
 * `aiHero` — the night hero: the badge with the Academorix AI mark and its status chip, the page's
 * one h1, the actions (a ghost button and a quiet link; the page's lime action is the closing
 * band's), beside the Assistant's answer with the sources it used lifted in front of it.
 */
export interface AiHeroSection extends SectionBase {
  _type: "aiHero";
  title: string;
  body: string;
  /** The badge beside the AI mark ("Academorix AI · On every plan"). */
  badge?: string;
  /** The chip beside the badge (words from `siteSettings.land.status`). */
  status?: ShipStatus;
  ctas?: Cta[];
  shot: ProductShot;
  /** The sources card lifted in front of the answer (`frame: "stage"`). */
  lift?: ProductShot;
  /** How wide the lifted card is drawn on desktop, in px. */
  liftWidth?: number;
}

/** One phase of the engine: what happens, why it is safe, and its numbered lines. */
export interface AiPhase {
  /** The phase's short name in the index ("Collect the records"). */
  label: string;
  title: string;
  body: string;
  /** Numbered lines; the page numbers them "1.1", "1.2" … */
  specs: string[];
}

/**
 * `aiPhases` — how it works: the phases from data in to data out, an index of them beside the
 * engine drawn as a stack of slanted layers (the highlighted phase lit), and a card per phase with
 * its specification.
 */
export interface AiPhasesSection extends SectionBase {
  _type: "aiPhases";
  title: string;
  /** Accessible name of the index ("Engine phases"). */
  indexLabel: string;
  /** The word before a phase's number ("Phase"). */
  phaseLabel: string;
  /** The heading of a phase's numbered lines ("Specification"). */
  specsLabel: string;
  /** The ends of the stack drawing ("Data in", "Data out"). */
  dataIn: string;
  dataOut: string;
  /** What the stack drawing shows, for people who cannot see it. */
  stackAlt: string;
  /** The phase drawn lit (1-based), as the board highlights it. */
  highlight?: number;
  phases: AiPhase[];
  /** A last index entry after the phases ("Questions" → `#questions`). */
  more?: { label: string; href: string };
}

/** One kind of output for one group of people ("Coach brief"). */
export interface AiOutput {
  title: string;
  body: string;
}

/**
 * `aiOutputs` — data out: one answer as the Assistant gives it (a cropped screen in its tray) beside
 * a card per group of people with what each of them gets.
 */
export interface AiOutputsSection extends SectionBase {
  _type: "aiOutputs";
  title: string;
  shot: ProductShot;
  groups: { icon?: IconKey; title: string; outputs: AiOutput[] }[];
}

/** `aiChecks` — words on the start side and a list of ticks on the end side (for coaches, the office). */
export interface AiChecksSection extends SectionBase {
  _type: "aiChecks";
  title: string;
  checks: string[];
}

/**
 * `aiAllowance` — the allowance on every plan: the words and ticks beside a table of plans (credits,
 * video hours, plan price), every figure built from the price book by the document.
 */
export interface AiAllowanceSection extends SectionBase {
  _type: "aiAllowance";
  title: string;
  checks: string[];
  link?: LinkRef;
  /** Accessible name of the table's first column ("Allowance"). */
  rowsLabel: string;
  /** The plans, as columns ("Starter" …). */
  columns: string[];
  rows: { label: string; status?: ShipStatus; values: string[]; strong?: boolean }[];
}

/** Where one part of Academorix AI runs. */
export interface AiRegion {
  /** The country or region drawn as a flag. */
  flag: "ae" | "us" | "eu";
  name: string;
  body: string;
  /** `stored` (a tick) or `processed` (a bolt). */
  kind: "stored" | "processed";
  /** The chip's word ("Stored", "Processed"). */
  chip: string;
}

/**
 * `aiConsent` — consent and data use: three cards, then where each part runs (by country) beside
 * what it never reads, and the trust centre link.
 */
export interface AiConsentSection extends SectionBase {
  _type: "aiConsent";
  title: string;
  cards: { icon?: IconKey; title: string; body: string }[];
  whereLabel: string;
  regions: AiRegion[];
  whereNote?: string;
  neverLabel: string;
  never: string[];
  link?: LinkRef;
}

/** `aiQuestions` — the page's questions in two columns, with FAQPage JSON-LD when asked. */
export interface AiQuestionsSection extends SectionBase {
  _type: "aiQuestions";
  title: string;
  items: { q: string; a: string }[];
  structuredData?: boolean;
}

/** `aiNext` — the previous / next cards of the page's sibling group, above the closing band. */
export interface AiNextSection extends SectionBase {
  _type: "aiNext";
}

export type LandAiSection =
  | AiHeroSection
  | AiPhasesSection
  | AiOutputsSection
  | AiChecksSection
  | AiAllowanceSection
  | AiConsentSection
  | AiQuestionsSection
  | AiNextSection;
