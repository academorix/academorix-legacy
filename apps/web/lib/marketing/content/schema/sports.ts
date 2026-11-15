/** Sections for `/sports/[slug]`. Every field that describes the sport itself comes from the registry by slug. */
import type { Cta, LinkRef, PatternKey, SectionBase } from "./core";
import type { PersonaKey } from "./home";
import type { IconKey } from "./icons";
import type { ProductShot } from "./land";
import type { PictogramName } from "@academorix/brand/pictograms";

/** Brand programme colour used as a sport's tint (surfaces and illustrations only — volt stays the action colour). */
export type SportTint =
  | "team"
  | "aquatic"
  | "individual"
  | "combat"
  | "community"
  | "youth"
  | "academic"
  | "elite";

export type SportHeroVariant =
  | "pitchDiagonal"
  | "laneRipple"
  | "courtPerspective"
  | "keyArc"
  | "matGrid"
  | "apparatus"
  | "trackCurve";

/** Per-sport page theme — maps to a Sanity object on the `sport` document. */
export interface SportTheme {
  heroVariant: SportHeroVariant;
  motif: PatternKey;
  tint: SportTint;
  motion: "ballArc" | "ripple" | "rally" | "bounce" | "beltStripe" | "levelFill" | "sprint";
}

export interface SportHeroSection extends SectionBase {
  _type: "sportHero";
  /** Registry key. */
  sport: string;
  title: string;
  body: string;
  ctas: Cta[];
  /** Proof points under the headline. */
  bullets: string[];
  /**
   * Two quiet text links shown in place of `ctas` (2026-11 design: the header's "Book a demo"
   * stays the one lime action above the fold). Unset: `ctas` are drawn as buttons.
   */
  links?: LinkRef[];
  /**
   * The hero's picture: a console shot (`frame` browser, detail …) beside the words, or a card
   * (`frame` detail / stage) drawn over the sport's brand illustration.
   */
  shot?: ProductShot;
  /** The breadcrumb's parent page, e.g. "Sports" to `/sports`. */
  parent?: LinkRef;
}

export interface SportRolesSection extends SectionBase {
  _type: "sportRoles";
  sport: string;
  /** `label` renames the role on this page (e.g. "Instructors", "Students"). */
  items: { role: PersonaKey; label?: string; headline: string; points: string[] }[];
}

export interface SportTerminologySection extends SectionBase {
  _type: "sportTerminology";
  sport: string;
  /** Example sentence using the sport's words, e.g. "Saturday's {event} on {venue} 2". */
  example: string;
  /** The line under the example, e.g. "How a match reminder reads for football". */
  exampleCaption?: string;
  /** The heading of the sport's column, e.g. "In football". */
  columnLabel?: string;
  /** The heading of the general column, e.g. "In general". */
  generalLabel?: string;
  /** The general word for each term (`event` → "Event", `mvp` → "Best player award"). */
  terms?: {
    event: string;
    events: string;
    training: string;
    venue: string;
    score: string;
    mvp: string;
    squad: string;
    position: string;
  };
}

export interface SportAttributesSection extends SectionBase {
  _type: "sportAttributes";
  sport: string;
  /** How an assessment is taken in this sport (shown beside the attribute list). */
  howAssessed: string[];
  /** What is measured, as cards (ratings, position, fitness tests); unset: the registry's list. */
  cards?: { title: string; body: string; icon?: IconKey; pictogram?: PictogramName }[];
}

export interface PlayerCardSection extends SectionBase {
  _type: "playerCard";
  /** Card config slug in `lib/marketing/sport-cards.ts`. */
  sport: string;
  points: string[];
  /** One or two sentences under the title. */
  body?: string;
  /** The line after the points: who sees numbers by age. */
  ageRule?: string;
  /** The card as staff or a family see it (a shot of the real card). */
  shot?: ProductShot;
}

/** A row of every sport's card, side by side (sports index). */
export interface CardGallerySection extends SectionBase {
  _type: "cardGallery";
  /** Card slugs in display order. */
  sports: string[];
  /** Several cards side by side, as one shot. */
  shot?: ProductShot;
  /** Short points under the shot. */
  points?: { title: string; body: string }[];
  /** Alt text of each sport's sample card; `{sport}` is the sport's name. */
  cardAlt?: string;
}

export type SportSection =
  | CardGallerySection
  | SportHeroSection
  | SportRolesSection
  | SportTerminologySection
  | SportAttributesSection
  | PlayerCardSection;
