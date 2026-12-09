/**
 * New section types of the "ai" area of the 2026-11 redesign (`/ai`, Academorix AI, boards
 * LandAIPageP1 to P3, canvas v43, with the AI journey session's hero carousel and scroll journey
 * restored in place of the static hero and phases). Each is `{ _type, _key, ...fields }` extending `SectionBase`;
 * mirrored field for field in `apps/academorix/cms/src/constants/schema-types/sections/land/ai.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/ai/`.
 *
 * Numbers are never typed: the document builds every figure (credits, video hours, prices, packs,
 * trial days) from the price book in `@academorix/domain`; the journey's words may carry
 * `{credits.<plan>}` / `{credits.trial}` / `{video.<plan>}` tokens the page fills from the same book.
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { PhotoRef, ProductShot, ShipStatus } from "../land.constant";

/**
 * One slide of the hero's sport carousel: the athlete of that sport and one thing Academorix AI
 * does there, on a card over the picture. At most six slides (apps/academorix/docs/src/internal/standards/ui.md, Carousels).
 * The athlete is a child, so the picture is their drawn 3D character (`character`), never a
 * realistic photo of a child (ACA-2814); `photo` is for a scene with no child in it.
 */
export interface AiHeroSlide {
  /** Sport registry key (`football`, `swimming` …); the tab shows the sport's name in the page language. */
  sport: string;
  /** The athlete's drawn 3D character, a cut-out in `/cast` ("char-zayd"). Wins over `photo`. */
  character?: string;
  /** A library photo of that sport with no child in it; everyone in the library is fictional. */
  photo?: PhotoRef;
  /** Where the picture is cropped ("16% 32%"); the people sit on the far side, clear of the dissolve. */
  focus?: string;
  /** Where the athlete stands in the photo (fractions): the AI tracking frame locks onto it. */
  subject?: { x: number; y: number; w: number; h: number };
  /** The moment on the photo ("Tuesday, 18:40. The under-11s finish training."). */
  moment: string;
  /** The AI card: what Academorix AI prepared, in a few words, and one line of it. */
  aiTitle: string;
  aiBody: string;
  /** The line under it ("AI draft · check before sending"). */
  aiLabel: string;
}

/** `aiJourneyHero` — the page's one h1, beside a sport carousel whose photos dissolve into the brand's bars. */
export interface AiJourneyHeroSection extends SectionBase {
  _type: "aiJourneyHero";
  title: string;
  /** The sentence under the title. */
  body: string;
  /** Short facts beside the eyebrow ("On every plan"); each is a chip with a tick. */
  chips?: string[];
  ctas?: Cta[];
  slides: AiHeroSlide[];
  /** The sender named on each AI card ("Academorix AI"); the brand name when left out. */
  aiName?: string;
  /** Accessible name of the sport tabs ("Academorix AI in each sport"). */
  carouselLabel: string;
  /** The pause and play button of the carousels on the page. */
  pauseLabel: string;
  playLabel: string;
  /** The link down into the cases ("See it at work"), pointing at the first case's anchor. */
  follow?: { label: string; href: string };
}

/**
 * The picture a step shows on the stage. Each key is one arrangement of the bars plus the interface
 * pieces drawn over them (`components/land/sections/ai/stage`). Keys are identifiers (lower case and
 * hyphens), so the translation dictionaries leave them alone.
 */
export type AiSceneKey =
  | "engine-in"
  | "engine-asker"
  | "engine-removed"
  | "engine-gate"
  | "engine-checks"
  | "engine-out"
  | "assistant-brief"
  | "assistant-attention"
  | "assistant-prepared"
  | "assistant-blocks"
  | "agents-steps"
  | "agents-schedule"
  | "agents-decision"
  | "vision-detect"
  | "vision-metrics"
  | "vision-highlights"
  | "vision-suggest"
  | "controls-credits"
  | "controls-switches"
  | "controls-people"
  | "safety-where"
  | "safety-never"
  | "safety-kept";

/** One step of a chapter: what happens, why it is safe, and the picture it shows. */
export interface AiJourneyStep {
  /** Short name in the chapter rail ("Records in"). */
  label: string;
  title: string;
  body: string;
  scene: AiSceneKey;
  /** The step's numbered lines ("In detail"); the page numbers them 01, 02 … */
  specs?: string[];
  /** Shown as a chip when a step is not on sale yet; `shipped` (or none) shows nothing. */
  status?: ShipStatus;
}

/** One chapter of the journey: a part of Academorix AI, at a moment of the academy's day. */
export interface AiJourneyChapter {
  /** In-page anchor; the first case keeps `how-it-works` (older links point at it). */
  anchor: string;
  /** "01" … */
  number: string;
  /** The tab's short name ("The data engine"). */
  label: string;
  /** When it happens in the story ("Tuesday 18:45", "Next morning, 08:00"). */
  time: string;
  title: string;
  titleMark?: string;
  lede: string;
  status?: ShipStatus;
  steps: AiJourneyStep[];
}

/**
 * `aiJourney` — Academorix AI at work, as cases: a tab per case (the engine, Sidekick, agents,
 * vision, controls, safety), one large stage whose bars take the case's shape and then move from step
 * to step, and the case's steps beside it, playing one after another. The stage is decorative; every
 * step's words are in the step list. Each case keeps its anchor (`/ai#vision`).
 */
export interface AiJourneySection extends SectionBase {
  _type: "aiJourney";
  /** Accessible name of the case tabs ("Cases"). */
  railLabel: string;
  /** The pause and play button. */
  pauseLabel: string;
  playLabel: string;
  /** "Step" (before the step number in a card: "Step 1.2"). */
  stepLabel: string;
  /** "Chapter" (screen-reader prefix of the chapter number). */
  chapterLabel: string;
  /** "Specification" (the heading of a step's numbered lines). */
  specsLabel: string;
  /** Words of the status chips ("Beta", "Coming"). */
  statusWords?: { beta: string; coming: string };
  chapters: AiJourneyChapter[];
  /**
   * The words drawn on the stage (lane names, chips, the draft card …), by key. The stage is
   * decorative, so these are short labels; each key is used by one scene component.
   */
  stage: { key: string; text: string }[];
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

/**
 * `aiHeart` — the Assistant at the heart of the console (WEB-AI, owner 19 Nov): the words and three
 * points on the start side, a working frame of the Assistant answering on the end side, a Beta mark,
 * and the line that says what it never does. Every claim is tied to what is built.
 */
export interface AiHeartSection extends SectionBase {
  _type: "aiHeart";
  title: string;
  shot: ProductShot;
  /** Shown as a chip after the eyebrow ("beta" while the Assistant is in Beta). */
  status?: ShipStatus;
  points: { title: string; body: string }[];
  /** What it never does (the plan's guards, unchanged). */
  never: string;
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
  /**
   * The country or region drawn as a flag: `it` for Helsinki, Finland, where data is hosted for now
   * (legal v1.0.5, the owner-signed interim EU hosting of 3 Dec 2026, ACA-3137).
   */
  flag: "it" | "qa" | "ae" | "us" | "eu";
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
  | AiJourneyHeroSection
  | AiJourneySection
  | AiHeartSection
  | AiOutputsSection
  | AiChecksSection
  | AiAllowanceSection
  | AiConsentSection
  | AiQuestionsSection
  | AiNextSection;
