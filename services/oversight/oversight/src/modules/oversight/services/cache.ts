import { StructKeyspace, expireInSeconds } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../platform/service-kit/cache-cluster";

/*
 * The figures read, cached 60 seconds (CTO ruling of 26 Nov). Keyed by the authority and a SHA-256 of
 * the caller's reach and scope (`readKeyOf`), never a user: two officials with the same reach share one
 * answer, and one authority's key never meets another's. The value is counts and a time only.
 */

export interface FiguresCacheKey {
  authority: string;
  read: string;
}

export interface FiguresCacheEntry {
  /** The JSON of a `FiguresResponse`. */
  body: string;
}

export const FIGURES_CACHE_SECONDS = 60;

export const figuresCache = new StructKeyspace<FiguresCacheKey, FiguresCacheEntry>(cluster, {
  keyPattern: "oversight/figures/:authority/:read",
  defaultExpiry: expireInSeconds(FIGURES_CACHE_SECONDS),
});
