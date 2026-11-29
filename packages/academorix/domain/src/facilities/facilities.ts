/**
 * Facilities sit on top of scheduling's resources: a facility IS a
 * `SchedulingResource` (venue, hall, court, pitch, pool, lane) and this module
 * adds what hiring it out needs — opening hours, pricing, public booking rules,
 * blackout dates, maintenance windows and sub-divisions (half pitch, lane N).
 *
 * A sub-division is just a child resource: the scheduling conflict engine
 * already treats booking a parent as booking all of its children, so "whole
 * pitch" and "half pitch A" can never be sold twice.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import {
  resourceAncestors,
  resourcesOverlap,
  type ResourceKind,
  type SchedulingResource,
} from "../scheduling/resources";
import { zonedWallToUtc } from "../scheduling/timezone";
import { addDays, DEFAULT_OPENING_HOURS, validateOpeningHours, type WeeklyHours } from "./hours";
import { validatePricing, type FacilityPricing } from "./pricing";

/** Kinds of resource that are spaces (everything except a coach lane). */
export type FacilityKind = Exclude<ResourceKind, "coach">;
export const FACILITY_KINDS: readonly FacilityKind[] = [
  "venue",
  "hall",
  "court",
  "pitch",
  "pool",
  "lane",
];
export const FACILITY_KIND_LABEL: Readonly<Record<FacilityKind, string>> = {
  venue: "Venue",
  hall: "Hall",
  court: "Court",
  pitch: "Pitch",
  pool: "Pool",
  lane: "Lane",
};

export const isFacility = (r: Pick<SchedulingResource, "kind">): boolean => r.kind !== "coach";

/** Rules for families booking through the app (only when the academy turns it on). */
export interface PublicBookingRules {
  enabled: boolean;
  /** Bookings start on and last multiples of this. */
  slotMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  /** How far ahead a family may book. */
  horizonDays: number;
  /** Hours before the start a family may still cancel themselves. */
  cancelHours: number;
}

export const DEFAULT_PUBLIC_RULES: PublicBookingRules = {
  enabled: false,
  slotMinutes: 30,
  minMinutes: 60,
  maxMinutes: 120,
  horizonDays: 14,
  cancelHours: 24,
};

/** What facilities adds on top of a resource. `null` fields inherit from the parent. */
export interface FacilityProfile {
  resourceId: Id<"resource">;
  openingHours: WeeklyHours | null;
  pricing: FacilityPricing | null;
  publicBooking: PublicBookingRules;
  /** Free text: surface, lighting, changing rooms. */
  notes: string | null;
  version: number;
}

/** The nearest profile value up the tree (self first). */
function inherited<T>(
  resourceId: Id<"resource">,
  resources: readonly Pick<SchedulingResource, "id" | "parentId">[],
  profiles: readonly FacilityProfile[],
  pick: (p: FacilityProfile) => T | null,
): { value: T | null; from: Id<"resource"> | null } {
  for (const id of [resourceId, ...resourceAncestors(resourceId, resources)]) {
    const p = profiles.find((x) => x.resourceId === id);
    const v = p ? pick(p) : null;
    if (v !== null && v !== undefined) return { value: v, from: id };
  }
  return { value: null, from: null };
}

export function effectiveHours(
  resourceId: Id<"resource">,
  resources: readonly Pick<SchedulingResource, "id" | "parentId">[],
  profiles: readonly FacilityProfile[],
): { hours: WeeklyHours; from: Id<"resource"> | null } {
  const r = inherited(resourceId, resources, profiles, (p) => p.openingHours);
  return { hours: r.value ?? DEFAULT_OPENING_HOURS, from: r.from };
}

export function effectivePricing(
  resourceId: Id<"resource">,
  resources: readonly Pick<SchedulingResource, "id" | "parentId">[],
  profiles: readonly FacilityProfile[],
): { pricing: FacilityPricing | null; from: Id<"resource"> | null } {
  const r = inherited(resourceId, resources, profiles, (p) => p.pricing);
  return { pricing: r.value, from: r.from };
}

/** Public rules are the space's own (a lane may be bookable while the pool isn't). */
export function publicRulesOf(
  resourceId: Id<"resource">,
  profiles: readonly FacilityProfile[],
): PublicBookingRules {
  return profiles.find((p) => p.resourceId === resourceId)?.publicBooking ?? DEFAULT_PUBLIC_RULES;
}

export function validateProfile(p: Omit<FacilityProfile, "version">): string | null {
  if (p.openingHours) {
    const h = validateOpeningHours(p.openingHours);
    if (h) return h;
  }
  if (p.pricing) {
    const pr = validatePricing(p.pricing);
    if (pr) return pr;
  }
  const r = p.publicBooking;
  if (r.enabled) {
    if (!p.pricing && r.enabled) return "Set a price before opening public booking";
    if (![15, 30, 60].includes(r.slotMinutes)) return "Slots are 15, 30 or 60 minutes";
    if (r.minMinutes < r.slotMinutes || r.minMinutes % r.slotMinutes)
      return "The shortest booking must be a whole number of slots";
    if (r.maxMinutes < r.minMinutes || r.maxMinutes % r.slotMinutes)
      return "The longest booking must be at least the shortest, in whole slots";
    if (r.horizonDays < 1 || r.horizonDays > 90) return "Families can book 1–90 days ahead";
    if (r.cancelHours < 0 || r.cancelHours > 168) return "Cancellation cut-off is 0–168 hours";
  }
  return null;
}

// --- blackout dates + maintenance windows ---------------------------------------------------

export type FacilityBlockKind = "blackout" | "maintenance";
export const FACILITY_BLOCK_LABEL: Readonly<Record<FacilityBlockKind, string>> = {
  blackout: "Blackout",
  maintenance: "Maintenance",
};

/**
 * Time a space can't be used. A block on a parent closes every sub-division; a
 * block on a sub-division also stops the parent being booked whole.
 */
export interface FacilityBlock {
  id: Id<"facilityBlock">;
  resourceId: Id<"resource">;
  kind: FacilityBlockKind;
  reason: string;
  start: Iso;
  end: Iso;
  createdByUserId: Id<"user">;
  createdAt: Iso;
}

/** A blackout covers whole local days (inclusive) — the start of `from` to the end of `to`. */
export function blackoutSpan(
  from: IsoDate,
  to: IsoDate,
  timeZone: string,
): { start: Iso; end: Iso } {
  return {
    start: zonedWallToUtc(`${from}T00:00`, timeZone).toISOString(),
    end: zonedWallToUtc(`${addDays(to, 1)}T00:00`, timeZone).toISOString(),
  };
}

export function validateBlock(b: Pick<FacilityBlock, "reason" | "start" | "end">): string | null {
  if (!b.reason.trim()) return "Give a reason — staff and hirers see it";
  if (!(new Date(b.start) < new Date(b.end))) return "A block must end after it starts";
  if (new Date(b.end).getTime() - new Date(b.start).getTime() > 366 * 86_400_000)
    return "A block can't be longer than a year";
  return null;
}

/** Blocks that stop [start, end) on `resourceId` (its own, its parents' and its children's). */
export function blocksAffecting(
  resourceId: Id<"resource">,
  start: Iso,
  end: Iso,
  blocks: readonly FacilityBlock[],
  resources: readonly Pick<SchedulingResource, "id" | "parentId">[],
): FacilityBlock[] {
  return blocks.filter(
    (b) => b.start < end && start < b.end && resourcesOverlap(b.resourceId, resourceId, resources),
  );
}

// --- sub-divisions -------------------------------------------------------------------------

/** What a parent kind splits into. */
export const SUBDIVISION_KIND: Readonly<Partial<Record<FacilityKind, FacilityKind>>> = {
  venue: "hall",
  hall: "court",
  pitch: "pitch",
  pool: "lane",
  court: "court",
};

export interface SubdivisionPlan {
  kind: FacilityKind;
  names: readonly string[];
  /** Capacity of each part (null = split the parent's evenly, rounded down). */
  capacityEach: number | null;
}

/** Suggested names: pitch → "Half A", "Half B"; pool → "Lane 1" … */
export function suggestSubdivisionNames(parentKind: FacilityKind, count: number): string[] {
  const letters = "ABCDEFGHIJKL";
  const lettered = (word: string) =>
    Array.from({ length: count }, (_, i) => `${word} ${letters[i] ?? i + 1}`);
  if (parentKind === "pitch")
    return lettered(
      count === 2 ? "Half" : count === 3 ? "Third" : count === 4 ? "Quarter" : "Area",
    );
  if (parentKind === "pool") return Array.from({ length: count }, (_, i) => `Lane ${i + 1}`);
  if (parentKind === "hall" || parentKind === "court") return lettered("Court");
  return lettered("Area");
}

/**
 * Checks a split of `parent` and returns the child resources to create. Names must be
 * unique among the parent's children; ids are derived by the caller.
 */
export function planSubdivision(
  parent: SchedulingResource,
  plan: SubdivisionPlan,
  siblings: readonly Pick<SchedulingResource, "name" | "parentId">[],
): { ok: true; parts: Omit<SchedulingResource, "id" | "order">[] } | { ok: false; reason: string } {
  if (parent.kind === "coach") return { ok: false, reason: "Coaches can't be divided" };
  if (parent.kind === "lane") return { ok: false, reason: "A lane can't be divided further" };
  if (plan.names.length < 2 || plan.names.length > 12)
    return { ok: false, reason: "Split into 2–12 parts" };
  const names = plan.names.map((n) => n.trim());
  if (names.some((n) => !n)) return { ok: false, reason: "Every part needs a name" };
  const taken = new Set(
    siblings.filter((s) => s.parentId === parent.id).map((s) => s.name.toLowerCase()),
  );
  const seen = new Set<string>();
  for (const n of names) {
    if (taken.has(n.toLowerCase()) || seen.has(n.toLowerCase()))
      return { ok: false, reason: `"${n}" already exists here` };
    seen.add(n.toLowerCase());
  }
  if (plan.capacityEach !== null && (!Number.isInteger(plan.capacityEach) || plan.capacityEach < 1))
    return { ok: false, reason: "Capacity must be a whole number of at least 1" };
  const capacity =
    plan.capacityEach ??
    (parent.capacity !== null ? Math.max(1, Math.floor(parent.capacity / names.length)) : null);
  return {
    ok: true,
    parts: names.map((name) => ({
      kind: plan.kind,
      name,
      branchScopeId: parent.branchScopeId,
      parentId: parent.id,
      capacity,
      shared: false,
      staffId: null,
      sportKeys: parent.sportKeys,
    })),
  };
}
