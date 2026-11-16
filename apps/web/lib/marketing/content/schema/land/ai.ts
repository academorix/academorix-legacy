/**
 * New section types of the "ai" area of the 2026-11 redesign (`/ai`, the Academorix AI journey).
 * Each is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored field for field in
 * `apps/studio/schemaTypes/sections/land/ai.ts` and drawn by `apps/web/components/land/sections/ai/`.
 *
 * Numbers are never typed: words may carry `{tokens}` the components fill from the price book in
 * `@academorix/domain` (`{credits.starter}`, `{credits.pro}`, `{credits.business}`,
 * `{credits.enterprise}`, `{credits.trial}`, `{video.starter}` … `{video.enterprise}` in footage hours).
 */
import type { Cta, SectionBase } from "../core";
import type { PhotoRef, ShipStatus } from "../land";

/**
 * One slide of the hero's sport carousel: a session photo of that sport and one thing Academorix AI
 * does there, on a card over the photo. At most six slides (docs/standards/ui.md, Carousels).
 */
export interface AiHeroSlide {
  /** Sport registry key (`football`, `swimming` …); the tab shows the sport's name in the page language. */
  sport: string;
  /** A library photo of that sport; everyone in the library is fictional. */
  photo: PhotoRef;
  /** Where the photo is cropped ("16% 32%"); the people sit on the far side, clear of the dissolve. */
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

export type LandAiSection = AiJourneyHeroSection | AiJourneySection;
