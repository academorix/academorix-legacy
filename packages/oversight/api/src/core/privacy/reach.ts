import type { AdminArea, Office, SportKey } from "../../contracts/common";
import type { Reach } from "../../contracts/session";

/*
 * REACH, the rule that decides what an official may see (apps/academorix/docs/src/internal/specs/oversight-api.md, rule 2):
 * all of the jurisdiction, or the areas of the offices they work for, or areas granted to them
 * directly, each with everything under it, and optionally only some sports. Pure and
 * dependency-free: the fixture adapter and `services/oversight` run the same function. Reach is
 * always the caller's, read from their session, and never a request's (AGENTS.md rule 10).
 *
 * What lies outside reach is never "forbidden": the caller answers `not_found`, with the message
 * of an id that does not exist, so nothing is learned about what is there.
 */

/** The shape of the geography a reach is resolved against: the profile's areas and offices. */
export interface ReachGeography {
  areas: readonly Pick<AdminArea, "id" | "parentId">[];
  offices: readonly Pick<Office, "id" | "areaIds">[];
}

/** A place a figure or a record belongs to: its areas (a branch each) and its sport, if it has one. */
export interface ReachPlace {
  areaIds: readonly string[];
  sport?: SportKey;
  sports?: readonly SportKey[];
}

/** The grant, as the session carries it. */
export type ReachGrant = Pick<Reach, "all" | "officeIds" | "areaIds" | "sports">;

/**
 * The same grant as the sign-in session's authority principal, the invitation and the group mapping
 * carry it (`AuthorityReach`): `allReach`, offices, areas and a sport list (`null` for every sport).
 * Every function below takes either shape; `reachGrantOf` turns the second into the first.
 */
export interface WireReach {
  allReach: boolean;
  officeIds: readonly string[];
  areaIds: readonly string[];
  sports: readonly SportKey[] | null;
}

/** A grant in either shape. */
export type ReachInput = ReachGrant | WireReach;

/** The session's grant of a wire reach: `allReach` is `all`, no sport list is every sport. */
export const reachGrantOf = (reach: ReachInput): ReachGrant =>
  "allReach" in reach
    ? {
        all: reach.allReach,
        officeIds: reach.officeIds,
        areaIds: reach.areaIds,
        sports: reach.sports ?? "all",
      }
    : reach;

/**
 * Every area the grant covers: the whole geography when it is `all`, else the areas of its
 * offices and the areas granted directly, each with every area under it. An id the geography
 * does not have covers nothing.
 */
export function areasInReach(input: ReachInput, geography: ReachGeography): ReadonlySet<string> {
  const grant = reachGrantOf(input);
  if (grant.all) return new Set(geography.areas.map((a) => a.id));
  const children = new Map<string, string[]>();
  for (const a of geography.areas) {
    if (a.parentId === null) continue;
    children.set(a.parentId, [...(children.get(a.parentId) ?? []), a.id]);
  }
  const known = new Set(geography.areas.map((a) => a.id));
  const granted = [
    ...grant.areaIds,
    ...geography.offices.filter((o) => grant.officeIds.includes(o.id)).flatMap((o) => o.areaIds),
  ].filter((id) => known.has(id));
  const covered = new Set<string>();
  const visit = (id: string) => {
    if (covered.has(id)) return;
    covered.add(id);
    for (const child of children.get(id) ?? []) visit(child);
  };
  granted.forEach(visit);
  return covered;
}

/** A grant resolved once against a geography, for a caller that asks many times (a list). */
export interface ResolvedReach {
  /** Every covered area id. */
  readonly areas: ReadonlySet<string>;
  /** Whether this area is covered. */
  covers(areaId: string): boolean;
  /** Whether a place is inside reach (see `inReach`). */
  includes(place: ReachPlace): boolean;
}

export function resolveReach(input: ReachInput, geography: ReachGeography): ResolvedReach {
  const grant = reachGrantOf(input);
  const areas = areasInReach(grant, geography);
  return {
    areas,
    covers: (areaId) => areas.has(areaId),
    includes: (place) => {
      if (!place.areaIds.some((id) => areas.has(id))) return false;
      const sports = place.sports ?? (place.sport ? [place.sport] : []);
      return sports.length === 0 || sports.some((s) => sportInReach(grant, s));
    },
  };
}

/** Whether the grant covers this area (an area includes everything under it). */
export const areaInReach = (grant: ReachInput, geography: ReachGeography, areaId: string) =>
  resolveReach(grant, geography).covers(areaId);

/** Whether the grant covers this sport (`"all"` covers every sport). */
export const sportInReach = (input: ReachInput, sport: SportKey) => {
  const grant = reachGrantOf(input);
  return grant.sports === "all" || grant.sports.includes(sport);
};

/**
 * Whether a place is inside reach: any one of its areas is covered (an academy with a branch in
 * a covered area is in reach whatever its other branches are), and, when the grant limits sports,
 * at least one of its sports is covered (a place with no sport stands for none and passes).
 */
export const inReach = (grant: ReachInput, geography: ReachGeography, place: ReachPlace) =>
  resolveReach(grant, geography).includes(place);

/** The offices whose areas the grant covers: all of them when it is `all`. */
export const officesInReach = (input: ReachInput, geography: ReachGeography) => {
  const grant = reachGrantOf(input);
  return geography.offices.filter((o) => grant.all || grant.officeIds.includes(o.id));
};
