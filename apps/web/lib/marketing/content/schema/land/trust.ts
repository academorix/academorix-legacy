/**
 * New section types of the "trust" area of the 2026-11 redesign (`/trust`, the trust centre), and
 * the residency map that the existing `dataResidency` section carries in its optional `map` field.
 * Each section is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/trust.ts` and drawn by
 * `apps/web/components/land/sections/trust/`.
 *
 * Facts that live in code are never typed here: a data region's cloud region, whether it is live or
 * coming, and its flag come from the data-region registry in `@academorix/domain`
 * (`data-regions.ts`). A place's words may carry `{cloudRegion}`, filled from that registry.
 */
import type { Cta, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { ProductShot } from "../land";

/** One line of the hero's residency card, behind its icon. */
export interface TrustLine {
  icon?: IconKey;
  text: string;
}

/**
 * `trustHero` — the top of the trust centre, on night: eyebrow, the page title, a lead, a quiet
 * button and a link, and on the far side a card that says where the data is stored (the flag is the
 * live data region's, from the registry).
 */
export interface TrustHeroSection extends SectionBase {
  _type: "trustHero";
  title: string;
  body: string;
  /** The first is a button (never the lime one: the page's lime action is lower down), the second a quiet link. */
  ctas?: Cta[];
  card: { title: string; body: string; lines: TrustLine[] };
}

/** One row of `trustAccess`: words beside a shot. */
export interface TrustAccessRow {
  eyebrow?: string;
  title: string;
  body: string;
  checks?: string[];
  shot?: ProductShot;
}

/** `trustAccess` — "Who can see what": a section head, then rows of words beside a shot, alternating. */
export interface TrustAccessSection extends SectionBase {
  _type: "trustAccess";
  rows: TrustAccessRow[];
}

/**
 * What a place on the residency map is. A data region of the registry (`key` = its id, `uae`,
 * `ksa`) takes its kind from the registry's status (live: `stored`, coming soon: `future`); a
 * planned region is never shown.
 */
export type TrustPlaceKind = "stored" | "ai" | "sub" | "future" | "demo";

/**
 * One place on the map and in its list. Where it sits on the map, its flag and its arc come from
 * code by `key` (`components/land/sections/trust/places.ts`); a key with no geometry is listed only.
 */
export interface TrustPlace {
  /** Stable id: `uae`, `ksa`, `us-ai`, `se-ai`, `us-subs`, `eu-subs`, `demo`. */
  key: string;
  kind: TrustPlaceKind;
  /** The full name, e.g. "United Arab Emirates". */
  name: string;
  /** The map label's name, e.g. "UAE". */
  short: string;
  /** The map label's second part, e.g. "Stored here" (a coming region shows its chip instead). */
  role?: string;
  /** The chip's word, e.g. "Live", "Processed, not used to train models", "Coming". */
  chip?: string;
  /** One muted line under the name, e.g. "Amazon Web Services, UAE region ({cloudRegion})". */
  where: string;
  /** The points, as short lines. */
  points: string[];
  /** One line at the foot of the map card. */
  foot?: string;
  /** The list's muted line under the name, where it differs from the map card's `where`. */
  listWhere?: string;
  /** The list's points, where they differ from the map card's `points` (shorter lines). */
  listPoints?: string[];
}

/** The words of the residency map: places, legend, controls and the list under it. */
export interface TrustResidencyMap {
  /** Accessible name of the map, e.g. "Map: where academy data is stored and processed". */
  label: string;
  /** The pill on an AI-processing arc, e.g. "Processing only". */
  arcLabel: string;
  /** "Your academy": the point every arc starts from, and its card. */
  home: { label: string; body: string; points: string[] };
  /** Over the list of what is stored, in the stored region's card ("Stored here"). */
  storedLabel: string;
  places: TrustPlace[];
  legend: { stored: string; ai: string; sub: string; future: string };
  /** "Use Tab to move between places". */
  hint: string;
  /** The motion switch: "Pause animation" / "Play animation". */
  pause: string;
  play: string;
  /** Heading of the list under the map: "Every place on the map, as a list". */
  listTitle: string;
  /** Lines under the list: a bold start and the rest ("Global network:" + "Cloudflare, …"). */
  more: { icon?: IconKey; lead: string; text: string }[];
  /** "All sub-processors" (to `#sub-processors`). */
  link?: { label: string; href: string };
}

export type LandTrustSection = TrustHeroSection | TrustAccessSection;
