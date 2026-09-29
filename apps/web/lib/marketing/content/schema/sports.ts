/** Sections for `/sports/[slug]`. Every field that describes the sport itself comes from the registry by slug. */
import type { Cta, PatternKey, SectionBase } from "./core";
import type { PersonaKey } from "./home";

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
}

export interface SportRolesSection extends SectionBase {
  _type: "sportRoles";
  sport: string;
  items: { role: PersonaKey; headline: string; points: string[] }[];
}

export interface SportTerminologySection extends SectionBase {
  _type: "sportTerminology";
  sport: string;
  /** Example sentence using the sport's words, e.g. "Saturday's {event} on {venue} 2". */
  example: string;
}

export interface SportAttributesSection extends SectionBase {
  _type: "sportAttributes";
  sport: string;
  /** How an assessment is taken in this sport (shown beside the attribute list). */
  howAssessed: string[];
}

export interface PlayerCardSection extends SectionBase {
  _type: "playerCard";
  /** Card config slug in `lib/marketing/sport-cards.ts`. */
  sport: string;
  points: string[];
}

/** A row of every sport's card, side by side (sports index). */
export interface CardGallerySection extends SectionBase {
  _type: "cardGallery";
  /** Card slugs in display order. */
  sports: string[];
}

export type SportSection =
  | CardGallerySection
  | SportHeroSection
  | SportRolesSection
  | SportTerminologySection
  | SportAttributesSection
  | PlayerCardSection;
