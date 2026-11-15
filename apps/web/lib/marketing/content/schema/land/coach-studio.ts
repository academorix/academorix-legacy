/**
 * New section types of the "coach-studio" area of the 2026-11 redesign: the Coach Studio page,
 * `/product/coach-studio`, built from boards LandCoachStudioLayersP1–P3 (desktop) and
 * LandCoachStudioLayersPhoneP1–P3 (phone). Each is `{ _type, _key, ...fields }` extending
 * `SectionBase`; mirrored in `apps/studio/schemaTypes/sections/land/coach-studio.ts` and drawn by
 * `apps/web/components/land/sections/coach-studio/`.
 *
 * The page is one idea: Coach Studio's board is seven real layers (the editor's Layers panel). The
 * hero pulls them apart and, as the page scrolls, lets them settle into the flat editor; every later
 * section shows the same stack with one layer lifted, beside what that layer does.
 */
import type { Cta, SectionBase } from "../core";
import type { ProductShot } from "../land";

/** The seven layers of a Coach Studio board, bottom to top (each picks its drawing). */
export type StudioLayerKey =
  | "surface"
  | "zones"
  | "players"
  | "runs"
  | "setPieces"
  | "comments"
  | "ai";

/** One layer as the stack names it. Its number ("01") is its place in the list. */
export interface StudioLayer {
  key: StudioLayerKey;
  /** "Pitch surface". */
  title: string;
  /** The line under the name ("9-a-side, 73 × 46 m · locked"). */
  note: string;
  /** The words painted on the layer's own drawing, in its order ("30.0 × 30.0 m"). */
  pills?: string[];
}

/** The words a layer's state takes beside the stack. */
export interface StudioLayerWords {
  /** "Lifted": the layer a section is about. */
  lifted: string;
  /** "Hidden": a layer switched off (Present mode hides comments and drafts). */
  hidden: string;
  /** "Shown": read out on a layer chip that is on (the chip itself shows an eye). */
  shown: string;
}

/** A chip as the boards draw it: on (lime tint and its mark), off (muted, struck eye) or plain. */
export interface StudioChip {
  label: string;
  state?: "on" | "off";
}

/**
 * `studioLayersHero` — the page's top: the head, the three scroll states as chips, and the board
 * pulled apart into its layers, each named on a leader line. As the page scrolls the layers settle
 * into the flat editor (`editor`); under reduced motion the flat editor stands still with its layer
 * chips (`flatChips`); on a phone the stack is a still with the layers listed under it.
 */
export interface StudioLayersHeroSection extends SectionBase {
  _type: "studioLayersHero";
  title: string;
  /** The lede on a phone (shorter); the desktop one otherwise. */
  ledeShort?: string;
  ctas?: Cta[];
  /** Names of the three scroll states ("Lift the layers", "Let them settle", "Coach on one board"). */
  steps: string[];
  /** Accessible name of the state chips ("Scroll states"). */
  stepsLabel: string;
  /** The layers, bottom to top (seven: one per `StudioLayerKey`). */
  layers: StudioLayer[];
  words: StudioLayerWords;
  /** What the stack shows, for people who cannot see it. */
  stackLabel: string;
  /** Accessible name of the phone's list of layers ("The layers, top to bottom"). */
  legendLabel: string;
  /** The bracketed note beside the stack ("Scroll to settle" and one sentence). */
  note?: { label: string; body: string };
  /** The flat editor the layers settle into (a browser shot with an empty board). */
  editor: ProductShot;
  /** Reduced motion: the layer chips under the flat editor. */
  flatChips: StudioChip[];
  /** Accessible name of those chips ("Layers on the board"). */
  flatChipsLabel: string;
}

/** `studioScrollStates` — the three states of the hero side by side, on a rail from 0 to 100%. */
export interface StudioScrollStatesSection extends SectionBase {
  _type: "studioScrollStates";
  title: string;
  /** The rail's three marks ("0% scrolled", "50%", "100%"). */
  rail: string[];
  /** The three states: name, one line, and what the picture shows. */
  states: { title: string; body: string; label: string }[];
  /** The flat editor of the third state (the hero's own). */
  editor: ProductShot;
}

/** `studioRules` — a statement beside two columns of checks. */
export interface StudioRulesSection extends SectionBase {
  _type: "studioRules";
  title: string;
  /** The checks, read down the first column then the second. `phone`: kept on a phone too. */
  items: { text: string; phone?: boolean }[];
}

/** A staff comment in a card: the person's official photo, name, time and words. */
export interface StudioMessage {
  name: string;
  /** "16:38". */
  time: string;
  /** Library id of the person's official photo (staff only). */
  photo: string;
  text: string;
  /** A colleague mentioned at the start ("@Sara Nasser"). */
  mention?: string;
}

/**
 * A piece of the product drawn beside a lifted layer: a row of chips, a card, or the Assistant's
 * draft card. A card shows whichever parts it has, in this order: head, fields, chips, steps, runs,
 * messages, progress, body, actions, caption, note.
 */
export interface StudioBlock {
  _key: string;
  kind: "chips" | "card" | "draft";
  /** Shown on one width only (the phone boards drop some cards). */
  only?: "desktop" | "phone";
  /** The head's icon. */
  icon?: "zone" | "steps" | "share" | "ai";
  /** The card's head, or the label over a row of chips. */
  title?: string;
  /** Muted words at the end of the head ("Layer 02", "12 s"). */
  meta?: string;
  /** A status chip at the end of the head ("Staff only"). */
  badge?: string;
  /** Read-only fields ("Width 30.0 m"). */
  fields?: { label: string; value: string }[];
  /** What an "on" chip shows: a check, or an eye (a layer that is shown). */
  chipIcon?: "check" | "eye";
  chips?: StudioChip[];
  /** Step chips of a playback ("1 · 0 s"); `step` is the current one (0-based). */
  steps?: string[];
  step?: number;
  /** Numbered runs; `{n}` paints a shirt number ("{6} runs to the near post"). */
  runs?: string[];
  messages?: StudioMessage[];
  /** A progress line ("13 of 19 placed", "Layer 07"). */
  progress?: { label: string; meta?: string; done: number; total: number };
  body?: string;
  /** Drawn buttons of the product (not links); the last one is the main one. */
  actions?: string[];
  /** A muted caption at the foot ("AI draft · 1 credit so far"). */
  cap?: string;
  /** A small line under the chips ("Each player sees their own instruction in the app."). */
  note?: string;
}

/**
 * `studioLayerRow` — one layer lifted out of the stack beside what it does (boards: Zones, Players
 * and runs, Set pieces, Comments and sharing, AI drafts, Live on the pitch tablet). The eyebrow
 * carries the layer's number. `wide`: the head on one line, the stack beside a product shot.
 */
export interface StudioLayerRowSection extends SectionBase {
  _type: "studioLayerRow";
  title: string;
  /** The lede on a phone (shorter); the desktop one otherwise. */
  ledeShort?: string;
  /** The lifted layer. */
  layer: StudioLayerKey;
  /** Layers switched off in this view (drawn faint and dashed, named "Hidden"). */
  hidden?: StudioLayerKey[];
  /** The lifted label's line, when it differs from the layer's own note. */
  liftNote?: string;
  /** The stack on the end side instead of the start side. */
  flip?: boolean;
  layout?: "row" | "wide";
  /** What the stack shows, for people who cannot see it. */
  stackLabel: string;
  blocks?: StudioBlock[];
  /** A product shot beside the stack (`wide`: the tablet in Present mode). Wide screens only. */
  shot?: ProductShot;
  /** A small muted line at the end ("Other sports bring their own restarts …"). */
  note?: string;
}

export type LandCoachStudioSection =
  | StudioLayersHeroSection
  | StudioScrollStatesSection
  | StudioRulesSection
  | StudioLayerRowSection;
