/**
 * The geometry of the residency map (in the 1200 × 643 space of `world.ts`): where each place sits,
 * its label side and arc, and the phone's crop. Plain data, shared by the server sections and the
 * map's client island.
 */
import type { TrustPlace, TrustPlaceKind } from "@/src/constants/marketing/content";

import type { CountryCode } from "../../kit/country-flag";

/** A flag the map shows: the site's one flag set (`kit/country-flag.tsx`, ACA-2321). */
export type FlagCode = CountryCode;

/**
 * Where academy data is stored, for places the data-region registry does not list: Amazon Web
 * Services in Helsinki, Finland, for now (legal v1.0.5 DPA §8, the owner-signed interim EU hosting of
 * 3 Dec 2026, ACA-3137; the place keeps its key `qa` from when it was Google Cloud in Doha, Qatar).
 * The UAE is where an academy operates (CTO ruling 28 Nov, ACA-2543).
 */
export const HOSTING_PLACES: Readonly<Record<string, "live" | "coming">> = {
  qa: "live",
};

/** Which side of its point a map label sits on (geography: physical, never mirrored). */
export type LabelSide = "l" | "r" | "b";

export interface Geo {
  x: number;
  y: number;
  side: LabelSide;
  /** The label's side on a phone, where it differs (the crop is narrow). */
  phoneSide?: LabelSide;
  /** The control point of the arc from "Your academy" (a quadratic curve); no arc without it. */
  curve?: readonly [number, number];
  /** Where an AI arc's pill sits, clear of the labels (the curve's middle when unset). */
  pill?: readonly [number, number];
}

/** "Your academy": where every arc starts. */
export const HOME = { x: 912, y: 452.9 } as const;

/** The map's size in its own units (the outline in `world.ts` is drawn in this space). */
export const MAP_W = 1200;
export const MAP_H = 643;

/** The crop shown on a phone (the Gulf and Europe); a place outside it gets a chip at the edge. */
export const PHONE_VIEW = { x0: 540, y0: 80, w: 470, h: 402 } as const;

export const GEO: Record<string, Geo> = {
  uae: { x: 873.6, y: 345, side: "b", curve: [905, 420] },
  // Helsinki, Finland (the interim EU hosting, ACA-3137): the key stays `qa` (see HOSTING_PLACES).
  qa: { x: 726.7, y: 116.8, side: "b" },
  ksa: { x: 828, y: 348, side: "l" },
  "us-ai": { x: 141.6, y: 262.4, side: "r", curve: [600, -160], pill: [563, 99] },
  "se-ai": { x: 691.2, y: 122.4, side: "r", curve: [640, 430], pill: [703, 380] },
  "us-subs": { x: 196, y: 336, side: "r" },
  "eu-subs": { x: 629, y: 219, side: "l", phoneSide: "r" },
  "eu-region": { x: 677, y: 197, side: "r" },
  // Interim EU hosting (ACA-3137): shown only on a build that names the entry (Milan, Paris).
  "eu-milan": { x: 646, y: 212, side: "b" },
  "eu-paris": { x: 611, y: 190, side: "l" },
};

export const FLAG: Record<string, FlagCode> = {
  uae: "AE",
  qa: "FI",
  ksa: "SA",
  "us-ai": "US",
  "se-ai": "SE",
  "us-subs": "US",
  "eu-subs": "EU",
  "eu-region": "EU",
  "eu-milan": "IT",
  "eu-paris": "FR",
};

/** A place with what code adds to its words. */
export interface ResolvedPlace extends TrustPlace {
  kind: TrustPlaceKind;
  flag?: FlagCode;
  geo?: Geo;
  /** The data region's cloud region ("me-central-1"), set in a code face inside `where`. */
  code?: string;
  /** The pill's spot on an AI arc (the middle of the curve). */
  pill?: { x: number; y: number };
}

/** The middle of the quadratic curve from `HOME` through `c` to `p`. */
export function midpoint(p: { x: number; y: number }, c: readonly [number, number]) {
  return {
    x: 0.25 * HOME.x + 0.5 * c[0] + 0.25 * p.x,
    y: 0.25 * HOME.y + 0.5 * c[1] + 0.25 * p.y,
  };
}

/** The arc path from "Your academy" to a place, in map units. */
export function arcPath(geo: Geo): string | null {
  if (!geo.curve) return null;
  return `M${HOME.x} ${HOME.y}Q${geo.curve[0]} ${geo.curve[1]} ${geo.x} ${geo.y}`;
}

/** Whether a place has an arc from "Your academy" (the live region and the AI processing places). */
export function hasArc(p: Pick<ResolvedPlace, "kind" | "geo">): boolean {
  return !!p.geo?.curve && (p.kind === "stored" || p.kind === "ai");
}

/** Whether a point is outside the phone's crop (it then gets a chip at the edge). */
export function offPhone(p: { x: number; y: number }): boolean {
  const { x0, y0, w, h } = PHONE_VIEW;
  return p.x < x0 || p.x > x0 + w || p.y < y0 || p.y > y0 + h;
}
