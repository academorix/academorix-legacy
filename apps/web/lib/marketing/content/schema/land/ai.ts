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

/** `aiJourneyHero` — the page's one h1, beside a session photo that dissolves into the brand's bars. */
export interface AiJourneyHeroSection extends SectionBase {
  _type: "aiJourneyHero";
  title: string;
  /** The sentence under the title. */
  body: string;
  /** Short facts beside the eyebrow ("On every plan"); each is a chip with a tick. */
  chips?: string[];
  ctas?: Cta[];
  /** A library photo of a session (`img-004`); everyone in the library is fictional. */
  photo: PhotoRef;
  /** The moment the page follows, shown on the photo ("Tuesday, 18:40. The under-11s finish training."). */
  moment: string;
  /** The link down into the journey ("Follow the session"), pointing at the first chapter's anchor. */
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
  /** In-page anchor; the first chapter keeps `how-it-works` (older links point at it). */
  anchor: string;
  /** "01" … */
  number: string;
  /** The rail's short chapter name ("The data engine"). */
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
 * `aiJourney` — the scroll-linked journey: a sticky chapter rail, one sticky stage whose bars move
 * from step to step, and the step cards. The stage is decorative; every step's words are in the cards.
 */
export interface AiJourneySection extends SectionBase {
  _type: "aiJourney";
  /** Accessible name of the chapter rail ("Chapters of the journey"). */
  railLabel: string;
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
