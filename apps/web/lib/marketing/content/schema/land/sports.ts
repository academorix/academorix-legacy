/**
 * New section types of the "sports" area of the 2026-11 redesign: the sports index (`/sports`) and
 * the sport pages (`/sports/[slug]`). Each is `{ _type, _key, ...fields }` extending `SectionBase`;
 * mirrored in `apps/studio/schemaTypes/sections/land/sports.ts`, drawn by
 * `apps/web/components/land/sections/sports/`.
 *
 * Everything that describes a sport itself (its words, card, attributes, boards, competition
 * formats, the sports in each kind of board) comes from the sport registry in
 * `@academorix/domain` at render time; these sections hold only the marketing words.
 */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { Media, ProductShot, ShipStatus } from "../land";

/** A short point; a part that is not shipped carries its status (a chip, never typed in the words). */
export interface SportPoint {
  text: string;
  status?: ShipStatus;
}

/** A card of a sport page: a pictogram or icon, a title, one or two sentences, a status. */
export interface SportFeature {
  title: string;
  body: string;
  pictogram?: PictogramName;
  icon?: IconKey;
  status?: ShipStatus;
}

/** `sportsHero` — the sports index's hero: the words, one quiet link, and a wide console shot under them. */
export interface SportsHeroSection extends SectionBase {
  _type: "sportsHero";
  title: string;
  body: string;
  /** A quiet link under the words, e.g. "Your sport isn't listed?" to `#any-sport`. */
  link?: LinkRef;
  shot?: ProductShot;
}

/**
 * `sportDirectory` — every registry sport as a tile: its words, its card and what it can do come
 * from the registry; the tile's card line and link words come from here. The universal profile
 * closes the grid (`other`).
 */
export interface SportDirectorySection extends SectionBase {
  _type: "sportDirectory";
  items: {
    /** Registry key. */
    sport: string;
    /** One line about the card, e.g. "Rating card: six ratings and a tier". */
    card: string;
    /** The link's words, e.g. "See football". */
    linkLabel: string;
    /**
     * The registry capabilities to show as chips, in order (only those the sport has); unset: its
     * first three that have words in `capabilities`.
     */
    show?: string[];
  }[];
  /** Words for the registry's capabilities (`key` = the registry's capability, e.g. `LEAGUE_TABLE`). */
  capabilities: { key: string; label: string }[];
  /** The last tile: any other sport on the universal profile. */
  other?: { title: string; body: string; link: LinkRef };
}

/**
 * `sportFacts` — a sport's facts at a glance with a visible head (eyebrow and title) and each fact
 * on its own card (LandSportVolleyball, LandSportHandball). The values are registry counts.
 */
export interface SportFactsSection extends SectionBase {
  _type: "sportFacts";
  items: { value: string; label: string }[];
}

/** `sportStudioModes` — Coach Studio's three kinds of board; the sports under each come from the registry. */
export interface SportStudioModesSection extends SectionBase {
  _type: "sportStudioModes";
  items: {
    /** The registry's studio mode. */
    mode: "field" | "sets" | "sequence";
    title: string;
    body: string;
    pictogram?: PictogramName;
    icon?: IconKey;
  }[];
}

/** `sportRegistry` — one registry for every academy, beside a card for a sport that is not built in. */
export interface SportRegistrySection extends SectionBase {
  _type: "sportRegistry";
  body: string;
  points?: string[];
  aside: { eyebrow?: string; title: string; points: string[]; link?: LinkRef };
}

/** `sportGroups` — how a sport's groups are run (squads, classes): words beside a shot or a photo. */
export interface SportGroupsSection extends SectionBase, Media {
  _type: "sportGroups";
  title: string;
  body: string;
  points?: SportPoint[];
  /** Put the picture on the reading-start side. */
  flip?: boolean;
}

/**
 * `sportCompetition` — how a sport competes or grades: a lede, optionally numbered steps, up to
 * two shots (the second may carry a short text under it), and cards.
 */
export interface SportCompetitionSection extends SectionBase {
  _type: "sportCompetition";
  /** Registry key. */
  sport: string;
  /**
   * Draw the sport's belt order from the registry under the head; the words under each belt:
   * `stripes` (`{count}` is the registry's stripes per belt) and `top` for the last belt.
   */
  belts?: { stripes: string; top: string };
  /** Numbered steps; `title` is the bold lead-in. */
  steps?: { title: string; body: string }[];
  /** Short points beside a single shot (the words and the shot side by side, no cards). */
  points?: SportPoint[];
  shots?: ProductShot[];
  /** Words under the last shot, e.g. the formats and tie-breaks. */
  aside?: { title: string; body: string };
  items?: SportFeature[];
}

/** `sportStudio` — the sport's Coach Studio board: words beside the board's shot. */
export interface SportStudioSection extends SectionBase, Media {
  _type: "sportStudio";
  title: string;
  body: string;
  points?: SportPoint[];
  flip?: boolean;
}

/** `sportFeatures` — cards with a status each (apps for a sport, tournaments). */
export interface SportFeaturesSection extends SectionBase {
  _type: "sportFeatures";
  items: SportFeature[];
  columns?: 2 | 3 | 4;
}

/** `sportLinks` — the solution pages for this sport, as wide link cards. */
export interface SportLinksSection extends SectionBase {
  _type: "sportLinks";
  items: {
    eyebrow?: string;
    title: string;
    body: string;
    href: string;
    linkLabel: string;
    pictogram?: PictogramName;
    icon?: IconKey;
  }[];
}

export type LandSportsSection =
  | SportsHeroSection
  | SportFactsSection
  | SportDirectorySection
  | SportStudioModesSection
  | SportRegistrySection
  | SportGroupsSection
  | SportCompetitionSection
  | SportStudioSection
  | SportFeaturesSection
  | SportLinksSection;
