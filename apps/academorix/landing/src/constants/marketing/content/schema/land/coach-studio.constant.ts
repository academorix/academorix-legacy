/**
 * New section types of the "coach-studio" area of the 2026-11 redesign: the Coach Studio page,
 * `/product/coach-studio`, built from boards LandCoachStudioLayersP1–P4 (desktop) and
 * LandCoachStudioLayersPhoneP1–P4 (phone), canvas v43. Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/coach-studio.constant.ts` and
 * drawn by `apps/academorix/landing/src/components/land/sections/coach-studio/`.
 *
 * The page is one idea, for every sport: Coach Studio's board is seven real layers (the editor's
 * Layers panel). The hero pulls them apart over the surface of the sport picked (court, pitch,
 * pool, mat); every later section lifts one layer out of another sport's stack, beside what that
 * layer does; then session plans, Present mode on the tablet, and the three kinds of board.
 */
import type { SectionBase, Cta } from "../core.constant";
import type { ProductShot } from "../land.constant";

/** The seven layers of a Coach Studio board, bottom to top (each picks its drawing). */
export type StudioLayerKey =
  | "surface"
  | "zones"
  | "players"
  | "runs"
  | "setPieces"
  | "comments"
  | "ai";

/**
 * The drawings a stack can show: the six field boards drawn layer by layer, and the surfaces of
 * the sports whose board is a set or a sequence (their upper layers are left empty).
 */
export type StudioBoardKey =
  | "basketball"
  | "volleyball"
  | "football"
  | "handball"
  | "tennis"
  | "padel"
  | "pool"
  | "track"
  | "mat";

/** One layer as the stack names it. Its number ("01") is its place in the list. */
export interface StudioLayer {
  key: StudioLayerKey;
  /** "Court surface". */
  title: string;
  /** The line under the name ("Half court, 14 × 15 m · locked"). */
  note: string;
  /** The words painted on the layer's own drawing, in its order ("Paint 5.8 × 4.9 m"). */
  pills?: string[];
}

/** One sport of the hero's switch, with its stack (also used by the sections that lift a layer). */
export interface StudioSport {
  /** Unique on the page; sections name the stack they lift from with it ("volleyball"). */
  key: string;
  /** "Basketball". */
  label: string;
  /** Which drawing the stack shows. */
  board: StudioBoardKey;
  /** The drill on the editor bar over the stack ("Horns, 5 v 5"). */
  drill: string;
  /** The surface on that bar ("Basketball · half court"). */
  surface: string;
  /** What the stack shows, for people who cannot see it. */
  stackLabel: string;
  /** The layers, bottom to top (seven: one per `StudioLayerKey`). */
  layers: StudioLayer[];
}

/** The words a layer's state takes beside the stack. */
export interface StudioLayerWords {
  /** "Lifted": the layer a section is about. */
  lifted: string;
  /** "Hidden": a layer switched off. */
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
 * `studioLayersHero` — the page's top: the Studio lockup and its plan chip, the head, the sport
 * switch, and the picked sport's board pulled apart into its layers, each named on a leader line
 * (a phone lists them under the stack). The stack's pose is one CSS number, `--p`, held at 0 here:
 * the later motion pass settles it into the flat board with the scroll.
 */
export interface StudioLayersHeroSection extends SectionBase {
  _type: "studioLayersHero";
  title: string;
  /** A phone board's shorter lede. Not drawn: a phone says the whole lede (ACA-2291). */
  ledeShort?: string;
  ctas?: Cta[];
  /** The chip beside the lockup ("On every plan"). */
  badge?: string;
  /** Accessible name of the lockup ("Studio by Academorix"). */
  lockupLabel: string;
  /** Accessible name of the sport switch ("Sport: the board draws that sport's surface"). */
  sportsLabel: string;
  /** The sports of the switch, in order; the page's stacks come from here. */
  sports: StudioSport[];
  /** The sport shown first (a `key` of `sports`). */
  sport: string;
  words: StudioLayerWords;
  /** Accessible name of the phone's list of layers ("The layers, top to bottom"). */
  legendLabel: string;
}

/**
 * `studioScrollStates` — the stack apart, closing up, and as one flat board in the editor
 * (a light cropped frame). `phone: false` drops a state on a phone (the phone board shows two).
 */
export interface StudioScrollStatesSection extends SectionBase {
  _type: "studioScrollStates";
  title: string;
  ledeShort?: string;
  /** The hero sport whose stack the first two states show. */
  sport: string;
  /** The three states: name, one line, what the picture shows. `phone` is not read: a phone shows all three (ACA-2291). */
  states: { title: string; body: string; label: string; phone?: boolean }[];
  /** The flat board of the third state. */
  shot: ProductShot;
}

/** `studioRules` — a statement beside two columns of checks. */
export interface StudioRulesSection extends SectionBase {
  _type: "studioRules";
  title: string;
  /** The checks, read down the first column then the second. `phone` is not read: a phone shows every check (ACA-2291). */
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

/** A row of a week list: the day, the group, what is planned and what is attached. */
export interface StudioWeekRow {
  day: string;
  title: string;
  meta: string;
  /** The attached chip ("Set attached"). */
  chip: string;
}

/**
 * A piece of the product drawn beside a lifted layer: a row of chips, a card, or the Assistant's
 * draft card. A card shows whichever parts it has, in this order: head, fields, chips, steps, runs,
 * week, messages, progress, body, actions, caption, note.
 */
export interface StudioBlock {
  _key: string;
  kind: "chips" | "card" | "draft";
  /**
   * `desktop` blocks draw at every width; `phone` blocks (a phone board's shorter copy) are never drawn:
   * a phone shows every block desktop shows (ACA-2291).
   */
  only?: "desktop" | "phone";
  /** The head's icon. */
  icon?: "zone" | "steps" | "share" | "ai" | "players" | "plan" | "week";
  /** The card's head, or the label over a row of chips. */
  title?: string;
  /** Muted words at the end of the head ("Layer 02", "12 s"). */
  meta?: string;
  /** A status chip at the end of the head ("Staff only"). */
  badge?: string;
  /** Read-only fields ("Width 4.9 m"). */
  fields?: { label: string; value: string }[];
  /** What an "on" chip shows: a check, or an eye (a layer that is shown). */
  chipIcon?: "check" | "eye";
  chips?: StudioChip[];
  /** Step chips of a playback ("1 · 0 s"); `step` is the current one (0-based). */
  steps?: string[];
  step?: number;
  /** Numbered runs; `{n}` paints a shirt number, `[[words]]` an attached chip. */
  runs?: string[];
  week?: StudioWeekRow[];
  messages?: StudioMessage[];
  /** A progress line ("9 of 14 placed", "Layer 07"). */
  progress?: { label?: string; meta?: string; done: number; total: number };
  body?: string;
  /** Drawn buttons of the product (not links); the last one is the main one. */
  actions?: string[];
  /** A muted caption at the foot ("AI draft · 1 credit so far"). */
  cap?: string;
  /** A small line under the chips ("Each player sees their own instruction in the app."). */
  note?: string;
}

/**
 * `studioLayerRow` — one layer lifted out of a sport's stack beside what it does (boards: Zones,
 * Players, Runs and arrows, Set pieces, Comments and sharing, AI drafts). The kicker carries the
 * layer's number.
 */
export interface StudioLayerRowSection extends SectionBase {
  _type: "studioLayerRow";
  title: string;
  /** A phone board's shorter lede. Not drawn: a phone says the whole lede (ACA-2291). */
  ledeShort?: string;
  /** The hero sport whose stack this section lifts from. */
  sport: string;
  /** The lifted layer. */
  layer: StudioLayerKey;
  /** The stack on the end side instead of the start side. */
  flip?: boolean;
  /** What the stack shows, for people who cannot see it. */
  stackLabel: string;
  blocks?: StudioBlock[];
  /** A small muted line at the end, wide screens only ("Each sport brings its own restarts …"). */
  note?: string;
}

/** `studioSessionPlans` — words beside the plan cards ("Plan the whole session, not one drill"). */
export interface StudioSessionPlansSection extends SectionBase {
  _type: "studioSessionPlans";
  title: string;
  ledeShort?: string;
  blocks: StudioBlock[];
}

/**
 * `studioPresent` — Present mode on the tablet ("Live on the touchline"): the head on one line,
 * then the tablet cut by its panel with the step control lifted in front of it, and a caption.
 */
export interface StudioPresentSection extends SectionBase {
  _type: "studioPresent";
  title: string;
  ledeShort?: string;
  /** The tablet's screen (frame `tablet`). */
  shot: ProductShot;
  /** The lifted step control ("Step 2 of 3", "Long pass to number 7 on the wing"); `bodyShort` is not drawn (ACA-2291). */
  lift: { title: string; body: string; bodyShort?: string };
}

/** `studioKinds` — the three kinds of board side by side, each a light cropped frame. */
export interface StudioKindsSection extends SectionBase {
  _type: "studioKinds";
  title: string;
  ledeShort?: string;
  kinds: { title: string; body: string; shot: ProductShot }[];
}

/** `studioNext` — the previous / next cards of the page's sibling group, above the closing band. */
export interface StudioNextSection extends SectionBase {
  _type: "studioNext";
}

export type LandCoachStudioSection =
  | StudioLayersHeroSection
  | StudioScrollStatesSection
  | StudioRulesSection
  | StudioLayerRowSection
  | StudioSessionPlansSection
  | StudioPresentSection
  | StudioKindsSection
  | StudioNextSection;
