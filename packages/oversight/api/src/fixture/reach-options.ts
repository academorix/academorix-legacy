import type { AccessReach, ReachKind, ReachOptions } from "../contracts/access";
import type { AuthorityReach } from "../contracts/session";
import type { ApiFieldError } from "../core/errors";
import { reachSelectionOf } from "../core/reach-selection";
import { areasInReach, officesInReach } from "../privacy/reach";
import { OFFICE_FIGURES } from "./figures";
import { OFFICES } from "./base";
import { NAMED_SPORT_KEYS } from "../core/sports";
import type { World, WorldOfficial } from "./world";

/*
 * What a reach picker offers and what an invitation, a member change or a group may give (spec 7.8.4
 * "Reach"). The caller can give only what is inside their own reach: an administrator with one office
 * cannot make another administrator of the whole authority. Shared by the access calls (and read by the
 * screens through `getReachOptions`); no jurisdiction's word is in it, only the profile's own ids.
 */

const MAX = { offices: 20, areas: 50, sports: 20 } as const;

const geographyOf = (world: World) => ({
  areas: world.profile.areas,
  offices: world.profile.organisation.offices,
});

/** The caller's own grant, as the wire writes it. */
const grantOf = (o: WorldOfficial): AuthorityReach => ({
  allReach: o.all,
  officeIds: o.officeIds,
  areaIds: [],
  sports: null,
});

export function reachOptionsOf(world: World, official: WorldOfficial): ReachOptions {
  const geography = geographyOf(world);
  const grant = grantOf(official);
  const covered = areasInReach(grant, geography);
  const offices = officesInReach(grant, geography);
  const kinds: ReachKind[] = official.all
    ? ["all", "offices", "areas", "sports"]
    : ["offices", "areas"];
  return {
    kinds,
    offices: offices.map((o) => {
      const slot = OFFICES.find((s) => world.officeOf[s].id === o.id);
      return {
        officeId: o.id,
        name: world.profile.organisation.offices.find((x) => x.id === o.id)!.name,
        areas: o.areaIds.length,
        academies: slot ? OFFICE_FIGURES[slot].academies : 0,
      };
    }),
    areas: world.profile.areas
      .filter((a) => covered.has(a.id))
      .map((a) => ({
        areaId: a.id,
        name: a.name,
        level: a.level,
        parentId: a.parentId,
        officeId:
          world.profile.organisation.offices.find((o) => o.areaIds.includes(a.id))?.id ?? null,
      })),
    sports: NAMED_SPORT_KEYS,
    max: MAX,
  };
}

/**
 * Whether the caller may give this reach: a whole authority only to a caller who has it, offices and
 * areas inside the caller's own, every sport one of the domain's named ones, and no more than the
 * options say. Pushes a `reach` field error and answers `false` when not.
 */
export function reachAllowed(
  world: World,
  official: WorldOfficial,
  reach: AuthorityReach,
  details: ApiFieldError[],
): boolean {
  const options = reachOptionsOf(world, official);
  const bad = (message: string): false => {
    details.push({ field: "reach", message });
    return false;
  };
  if (reach === null || typeof reach !== "object") return bad("Choose a reach.");
  const arrays = [reach.officeIds, reach.areaIds].every(
    (a) => Array.isArray(a) && a.every((v) => typeof v === "string"),
  );
  if (typeof reach.allReach !== "boolean" || !arrays)
    return bad("Choose the whole authority, offices or areas.");
  if (reach.sports !== null && !Array.isArray(reach.sports))
    return bad("Choose sports from the list.");
  if (
    reach.sports?.some((s) => !NAMED_SPORT_KEYS.includes(s)) ||
    (reach.sports?.length ?? 0) > MAX.sports
  )
    return bad("Choose sports from the list.");
  if (reachSelectionOf(reach) === null)
    return bad("Choose the whole authority, offices or areas, not several kinds at once.");
  if (reach.allReach) {
    return options.kinds.includes("all")
      ? true
      : bad("You can give only your own offices and areas.");
  }
  const offices = new Set(options.offices.map((o) => o.officeId));
  const areas = new Set(options.areas.map((a) => a.areaId));
  if (reach.officeIds.length > MAX.offices || reach.areaIds.length > MAX.areas)
    return bad("Choose fewer places.");
  if (
    !reach.officeIds.every((id) => offices.has(id)) ||
    !reach.areaIds.every((id) => areas.has(id))
  )
    return bad("Choose offices and areas of this authority that you may give.");
  return true;
}

/** A grant as the access list shows it. */
export function accessReachOf(reach: AuthorityReach): AccessReach {
  const selection = reachSelectionOf(reach);
  if (selection === null || selection.kind === "all") return { kind: "all" };
  if (selection.kind === "sports") return { kind: "sports", sports: selection.sports };
  const sports = selection.sports ? { sports: selection.sports } : {};
  if (selection.kind === "areas") return { kind: "areas", areaIds: selection.areaIds, ...sports };
  return selection.officeIds.length === 1
    ? { kind: "office", officeId: selection.officeIds[0]!, ...sports }
    : { kind: "offices", officeIds: selection.officeIds, ...sports };
}

/** The `all` / first-office text the sign-in flow's invitation record keeps. */
export const reachTextOfGrant = (reach: AuthorityReach): string =>
  reach.allReach ? "all" : (reach.officeIds[0] ?? reach.areaIds[0] ?? "all");
