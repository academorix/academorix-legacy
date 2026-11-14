/**
 * New section types of the "tours-run" area of the 2026-11 redesign: the product tours of the parts
 * an academy runs every day (`/product/schedule`, `/product/front-desk`, `/product/safety`,
 * `/product/coaching`, `/product/money`). Each is `{ _type, _key, ...fields }` extending
 * `SectionBase`; mirrored in `apps/studio/schemaTypes/sections/land/tours-run.ts` and drawn by
 * `apps/web/components/land/sections/tours-run/`.
 *
 * The tours use the generic types first (`hero`, `anchorNav`, `featureRow`, `featureGrid`, `faq`,
 * `cta`). These four cover what the boards draw and the generic types cannot: a point or a card
 * that carries its own status chip, a statement band, and a band with its title on one side.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { Media, ShipStatus } from "../land";

/** One point of a tour row. A point that is not shipped carries its own chip ("Coming"). */
export interface TourPoint {
  text: string;
  status?: ShipStatus;
}

/**
 * `tourRow` — a part of a product tour: words beside one picture, like `featureRow`, where a single
 * point can carry its own status. `sub` draws a smaller row that belongs to the row above it (the
 * term builder under "Every session in one calendar"); its title is an h3.
 */
export interface TourRowSection extends SectionBase, Media {
  _type: "tourRow";
  title: string;
  body?: string;
  points?: TourPoint[];
  /** Put the picture on the reading-start side. */
  flip?: boolean;
  status?: ShipStatus;
  /** A smaller row that belongs to the one above (an h3, less space). */
  sub?: boolean;
  link?: LinkRef;
}

/**
 * `tourIntro` — words without a picture: a statement band ("The problem", centred, on the muted
 * ground) or the head of the rows that follow it ("What you can do").
 */
export interface TourIntroSection extends SectionBase {
  _type: "tourIntro";
  /** The statement, drawn large. */
  body?: string;
  /** Centre the words (a statement band). */
  center?: boolean;
}

/**
 * `tourSplit` — a band with its title (and lede) on the reading-start side and its words on the
 * other: "No signal, no problem" (points with lime ticks) or "What we never do" (rules with a
 * cross, in two columns).
 */
export interface TourSplitSection extends SectionBase {
  _type: "tourSplit";
  title: string;
  /** The sentence beside the title, drawn as a lead. */
  body?: string;
  points: string[];
  /** `check`: a lime tick before each point; `never`: a cross, for rules the product never breaks. */
  kind?: "check" | "never";
  /** Points in two columns on wide screens. */
  columns?: 1 | 2;
}

/** One card of a `tourGrid`. */
export interface TourGridItem {
  title: string;
  body: string;
  icon?: IconKey;
  pictogram?: PictogramName;
  /** A card for something not shipped yet carries its chip ("Coming"). */
  status?: ShipStatus;
}

/** `tourGrid` — cards like `featureGrid`, where a single card can carry its own status chip. */
export interface TourGridSection extends SectionBase {
  _type: "tourGrid";
  items: TourGridItem[];
  columns?: 2 | 3 | 4;
}

export type LandToursRunSection =
  | TourRowSection
  | TourIntroSection
  | TourSplitSection
  | TourGridSection;
