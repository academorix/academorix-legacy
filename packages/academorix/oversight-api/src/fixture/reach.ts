import type { Band, FindingSeverity } from "../contracts/common";
import { ApiError } from "../core/errors";
import { resolveReach, type ResolvedReach } from "../privacy";
import { PILLAR_POINTS } from "./base";
import type { Caller } from "./runtime";
import type { World, WorldAcademy } from "./world";

/*
 * Helpers every domain of the fixture shares: the one `not_found`, who is inside reach, and
 * small sums. Reach is always the caller's (`official.leaves`), never a request's.
 */

/** Outside reach, outside role, or no such thing: one answer, one message (no existence leak). */
export const notFound = () => new ApiError("not_found", "Not found.");

export const sumFindings = (f: Partial<Record<FindingSeverity, number>>) =>
  (f.critical ?? 0) + (f.major ?? 0) + (f.minor ?? 0);

const resolved = new WeakMap<object, ResolvedReach>();

/** The caller's reach, resolved once against the world's areas and offices (`../privacy`). */
function reachOf({ world, official }: Caller): ResolvedReach {
  let r = resolved.get(official);
  if (!r) {
    r = resolveReach(
      { all: official.all, officeIds: official.officeIds, areaIds: [], sports: "all" },
      { areas: world.profile.areas, offices: world.profile.organisation.offices },
    );
    resolved.set(official, r);
  }
  return r;
}

/** An academy is in reach when its main branch, or any branch, is in an area the caller sees. */
export function inReach(caller: Caller, a: WorldAcademy): boolean {
  const { world } = caller;
  return reachOf(caller).includes({
    areaIds: [world.areaOf[a.leaf].id, ...a.branches.map((b) => b.areaId)],
  });
}

/** The academy with this id inside the caller's reach, or `not_found`. */
export function academyInReach(caller: Caller, id: string): WorldAcademy {
  const a = caller.world.academies.find((x) => x.id === id);
  if (!a || !inReach(caller, a)) throw notFound();
  return a;
}

/** The day a provisional academy's score arrives: 90 days of data. */
export function scoreOn(now: string, daysOfData: number): string {
  return addDays(now.slice(0, 10), 90 - daysOfData);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whether a gate standard of the academy is failed. */
export const gateFailed = (a: WorldAcademy) => Boolean(PILLAR_POINTS[a.key]?.gate);

/** Two letters for an initials tile, from a name (a title such as "Dr" is skipped). */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((w) => !/^(dr|mr|ms|mrs)\.?$/i.test(w));
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1]![0]! : (words[0]?.[1] ?? "");
  return `${first}${last}`.toUpperCase();
}

/** Two letters for an academy's tile: its first two words (a leading article is skipped). */
export function academyInitials(name: string): string {
  const words = name
    .split(/\s+/)
    .filter((w, i, all) => !(i === 0 && all.length > 2 && w.length <= 2));
  return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? words[0]?.[1] ?? ""}`.toUpperCase();
}

/** The band a score alone would give (no failed gate). */
export const bandOfScore = (score: number): Band =>
  score >= 70 ? "meets" : score >= 50 ? "improving" : "below";

export const officeIdOfArea = (world: World, areaId: string): string =>
  world.profile.organisation.offices.find((o) => o.areaIds.includes(areaId))?.id ?? "";
