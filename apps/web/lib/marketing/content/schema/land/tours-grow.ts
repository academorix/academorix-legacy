/**
 * New section types of the "tours-grow" area of the 2026-11 redesign: the product tours for
 * families, marketing, academy websites, apps and AI (`/product/<area>`). Each is
 * `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/tours-grow.ts`, drawn by
 * `apps/web/components/land/sections/tours-grow/`.
 *
 * - `growHero` — the top of a tour: words, actions and one or two product shots.
 * - `growGroup` — one part of a tour: a head, then rows of words beside a shot, a strip of shots
 *   and a footnote. A part not shipped yet carries `status: "coming"`.
 * - `growCards` — cards: an icon, words, points, a chip; also numbered phases.
 * - `growPairs` — "today" beside "with Academorix", line by line.
 * - `growSteps` — numbered steps to get started.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { Cta, LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { PhotoRef, ProductShot, ShipStatus } from "../land";

/** A caution beside a picture or an action: a warning chip and an optional quiet line. */
export interface GrowNotice {
  label: string;
  body?: string;
}

/** `growHero` — the top of a tour page: eyebrow, the page title, a lead, actions and the shots. */
export interface GrowHeroSection extends SectionBase {
  _type: "growHero";
  title: string;
  body: string;
  /** A chip above the title ("Academorix AI · Beta · On every plan"). */
  badge?: string;
  /** Draw the brand AI mark in the badge. */
  ai?: boolean;
  /** Short points under the lead, each behind an icon. */
  highlights?: { text: string; icon?: IconKey }[];
  ctas?: Cta[];
  /** A quiet text link under the actions ("See how it works"). */
  link?: LinkRef;
  /** One quiet line under the actions. */
  note?: string;
  noteIcon?: IconKey;
  notice?: GrowNotice;
  /** One shot, or two phones side by side. */
  shots: ProductShot[];
}

/** One row of a `growGroup`: words beside one picture. */
export interface GrowRow {
  _key?: string;
  anchor?: string;
  eyebrow?: string;
  title: string;
  titleMark?: string;
  body?: string;
  checks?: string[];
  shot?: ProductShot;
  photo?: PhotoRef;
  /** Put the picture on the reading-start side. */
  flip?: boolean;
  status?: ShipStatus;
  notice?: GrowNotice;
  link?: LinkRef;
}

/** How wide a shot sits in a group's strip of shots. */
export type GrowShotSpan = "third" | "half" | "twoThirds" | "full";

/**
 * `growGroup` — one part of a tour: the head (eyebrow, status chip, title, lede), then rows of
 * words beside a shot, a strip of shots and a footnote.
 */
export interface GrowGroupSection extends SectionBase {
  _type: "growGroup";
  /** A part that is not shipped: the chip sits above the title. */
  status?: ShipStatus;
  rows?: GrowRow[];
  shots?: { _key?: string; shot: ProductShot; variant?: GrowShotSpan }[];
  /** A footnote under the part, behind an info icon. */
  note?: string;
  link?: LinkRef;
}

/** One card of a `growCards` grid. */
export interface GrowCard {
  _key?: string;
  title: string;
  body: string;
  icon?: IconKey;
  pictogram?: PictogramName;
  /** A phase number ("1") with a short `kicker` beside it, instead of the icon tile. */
  step?: string;
  kicker?: string;
  /** Who the card is for, a quiet chip on the far side ("Coaches", "Everyone"). */
  tag?: string;
  checks?: string[];
  /** Numbered details under a line ("1.2" → "A fixed list of facts…"). */
  specs?: { key: string; text: string }[];
  status?: ShipStatus;
  /** A green chip for something that works today ("Connects today"). */
  chip?: string;
  /** A fine line at the foot of the card ("Add-on. Included on Pro, Business and Enterprise."). */
  note?: string;
  link?: LinkRef;
}

/** `growCards` — a grid of cards (2, 3 or 4 across), with an optional footnote. */
export interface GrowCardsSection extends SectionBase {
  _type: "growCards";
  items: GrowCard[];
  columns?: 2 | 3 | 4;
  note?: string;
  noteIcon?: IconKey;
  link?: LinkRef;
}

/** `growPairs` — what happens today beside what changes with Academorix, line by line. */
export interface GrowPairsSection extends SectionBase {
  _type: "growPairs";
  beforeLabel: string;
  afterLabel: string;
  pairs: { _key?: string; before: string; after: string }[];
}

/** `growSteps` — numbered steps to get started, with a footnote. */
export interface GrowStepsSection extends SectionBase {
  _type: "growSteps";
  items: { _key?: string; title: string; body: string }[];
  note?: string;
}

export type LandToursGrowSection =
  | GrowHeroSection
  | GrowGroupSection
  | GrowCardsSection
  | GrowPairsSection
  | GrowStepsSection;
