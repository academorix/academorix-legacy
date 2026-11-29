/**
 * What a session occupies (a venue, court, pitch, pool, lane — or a coach) and
 * the season calendar it is planned against (term breaks and public holidays).
 */
import type { Id, IsoDate } from "../core/ids";
import type { SportKey } from "../sports/sports";
import type { GeoPoint } from "../platform/tenancy";

export type ResourceKind = "venue" | "hall" | "court" | "pitch" | "pool" | "lane" | "coach";

export const RESOURCE_KINDS: readonly ResourceKind[] = [
  "venue",
  "hall",
  "court",
  "pitch",
  "pool",
  "lane",
  "coach",
];

export interface SchedulingResource {
  id: Id<"resource">;
  kind: ResourceKind;
  name: string;
  branchScopeId: Id<"scope">;
  /** A court inside a venue, a lane inside a pool. Booking a parent books its children. */
  parentId: Id<"resource"> | null;
  /** Athletes it holds at once; null = not limited. */
  capacity: number | null;
  /**
   * Several sessions may use it at once up to `capacity` (a pool split into
   * lanes by head count). When false, any overlap is a double-booking.
   */
  shared: boolean;
  /** For `kind: "coach"` — the staff member this lane represents. */
  staffId: Id<"staff"> | null;
  sportKeys: readonly SportKey[];
  /** Sort order within its branch (resource-view lanes). */
  order: number;
  /** Where it is (venues; sub-resources inherit their venue's). Absent = not mapped. */
  location?: GeoPoint | null;
}

/** Every ancestor id of a resource (nearest first). */
export function resourceAncestors(
  id: Id<"resource">,
  resources: readonly Pick<SchedulingResource, "id" | "parentId">[],
): Id<"resource">[] {
  const byId = new Map(resources.map((r) => [r.id, r]));
  const out: Id<"resource">[] = [];
  let cur = byId.get(id)?.parentId ?? null;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    out.push(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return out;
}

/** True when booking `a` and `b` at the same time uses the same space (same, or one contains the other). */
export function resourcesOverlap(
  a: Id<"resource">,
  b: Id<"resource">,
  resources: readonly Pick<SchedulingResource, "id" | "parentId">[],
): boolean {
  if (a === b) return true;
  return resourceAncestors(a, resources).includes(b) || resourceAncestors(b, resources).includes(a);
}

export function describeResource(
  r: Pick<SchedulingResource, "name" | "parentId">,
  resources: readonly Pick<SchedulingResource, "id" | "name">[],
): string {
  const parent = r.parentId ? resources.find((x) => x.id === r.parentId) : undefined;
  return parent ? `${parent.name} · ${r.name}` : r.name;
}

// --- season calendar -------------------------------------------------------------

export type CalendarBreakKind = "term_break" | "public_holiday" | "closure";

/** A range of days the season calendar treats specially. Dates are academy-local and inclusive. */
export interface CalendarBreak {
  id: Id<"calendarBreak">;
  kind: CalendarBreakKind;
  name: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  /** The academy is shut: sessions can't be scheduled (otherwise it's a warning). */
  closed: boolean;
}

export interface SeasonCalendar {
  seasonId: Id<"season">;
  name: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  timeZone: string;
  breaks: readonly CalendarBreak[];
}

/** The break covering a local date, if any (closures win over warnings). */
export function breakOn(date: IsoDate, breaks: readonly CalendarBreak[]): CalendarBreak | null {
  const hits = breaks.filter((b) => b.startsOn <= date && date <= b.endsOn);
  return hits.find((b) => b.closed) ?? hits[0] ?? null;
}

export function validateBreak(
  b: Pick<CalendarBreak, "name" | "startsOn" | "endsOn">,
  season: Pick<SeasonCalendar, "startsOn" | "endsOn" | "name">,
): string | null {
  if (!b.name.trim()) return "A break needs a name";
  if (b.endsOn < b.startsOn) return "A break must end on or after the day it starts";
  if (b.startsOn < season.startsOn || b.endsOn > season.endsOn)
    return `Breaks must fall inside ${season.name} (${season.startsOn} – ${season.endsOn})`;
  return null;
}
