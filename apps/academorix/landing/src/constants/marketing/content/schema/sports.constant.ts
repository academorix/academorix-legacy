/** Sections for `/sports/[slug]`. Every field that describes the sport itself comes from the registry by slug. */
import type { Cta, LinkRef, PatternKey, SectionBase } from "./core.constant";
import type { PersonaKey } from "./home.constant";
import type { IconKey } from "./icons.constant";
import type { ProductShot } from "./land.constant";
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
  /**
   * `label` renames the role on this page (e.g. "Instructors", "Students"); `linkLabel` is the
   * words of the link to the role's page (e.g. "For coaches").
   */
  items: {
    role: PersonaKey;
    label?: string;
    headline: string;
    points: string[];
    linkLabel?: string;
  }[];
  /** Short cards: each role's points read as one sentence, with no link to the role's page. */
  compact?: boolean;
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
  /** The rows of the table, in order (unset: all eight in the registry's order). */
  rows?: TerminologyRow[];
  /**
   * `table` (the default): the general word beside the sport's. `chips`: the sport's words as
   * chips, and the example drawn as a message from the academy (`messageFrom`, `messageTime`)
   * under `exampleCaption`.
   */
  layout?: "table" | "chips";
  messageFrom?: string;
  messageTime?: string;
}

export type TerminologyRow =
  | "event"
  | "events"
  | "training"
  | "venue"
  | "score"
  | "mvp"
  | "squad"
  | "position";

export interface SportAttributesSection extends SectionBase {
  _type: "sportAttributes";
  sport: string;
  /** How an assessment is taken in this sport (numbered, under the cards); may be empty. */
  howAssessed: string[];
  /**
   * What is measured, as cards (ratings, position, fitness tests); unset: the registry's list. A
   * card with no icon or pictogram is drawn as a short tile.
   */
  cards?: { title: string; body: string; icon?: IconKey; pictogram?: PictogramName }[];
  /** One line under the cards with a bold lead-in, e.g. "Fitness tests." and the tests. */
  note?: { title: string; body: string };
}

export interface PlayerCardSection extends SectionBase {
  _type: "playerCard";
  /** Card config slug in `src/functions/marketing/sport-cards.function.ts`. */
  sport: string;
  points: string[];
  /** One or two sentences under the title. */
  body?: string;
  /** The line after the points: who sees numbers by age. */
  ageRule?: string;
  /** The card as staff or a family see it (a shot of the real card). */
  shot?: ProductShot;
  /** Put the card on the reading-end side (unset: the card comes first, the words after it). */
  cardEnd?: boolean;
  /** `numbered` (the default) or `checks`: how the points are listed. */
  list?: "numbered" | "checks";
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
