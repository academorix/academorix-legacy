import type { ReachSelection } from "../contracts/access";
import type { AuthorityReach } from "../contracts/session";

/*
 * A reach as a form chooses it (`ReachSelection`) and as the wire carries it (`AuthorityReach`, the
 * sign-in session's own shape: invitations, member changes and the directory's group mapping all
 * use it). Pure and dependency-free: the fixture, the screens and `services/oversight` share it.
 *
 *   all                          { allReach: true,  officeIds: [], areaIds: [], sports: null }
 *   sports ["swimming"]          { allReach: true,  officeIds: [], areaIds: [], sports: ["swimming"] }
 *   offices ["o1", "o2"]         { allReach: false, officeIds: ["o1", "o2"], areaIds: [], sports: null }
 *   areas ["a1"], sports [...]   { allReach: false, officeIds: [], areaIds: ["a1"], sports: [...] }
 *
 * A grant that holds both offices and areas has no selection (`reachSelectionOf` answers `null`): a
 * form keeps it as it is and says so, it never rewrites it.
 */

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

/** The wire's grant of a selection. */
export function reachWireOf(selection: ReachSelection): AuthorityReach {
  switch (selection.kind) {
    case "all":
      return { allReach: true, officeIds: [], areaIds: [], sports: null };
    case "sports":
      return { allReach: true, officeIds: [], areaIds: [], sports: unique(selection.sports) };
    case "offices":
      return {
        allReach: false,
        officeIds: unique(selection.officeIds),
        areaIds: [],
        sports: selection.sports?.length ? unique(selection.sports) : null,
      };
    case "areas":
      return {
        allReach: false,
        officeIds: [],
        areaIds: unique(selection.areaIds),
        sports: selection.sports?.length ? unique(selection.sports) : null,
      };
  }
}

/** The selection a wire grant stands for, or `null` for one a form cannot show (offices and areas together, an empty grant). */
export function reachSelectionOf(wire: AuthorityReach): ReachSelection | null {
  const sports = wire.sports?.length ? unique(wire.sports) : null;
  if (wire.allReach) {
    if (wire.officeIds.length || wire.areaIds.length) return null;
    return sports ? { kind: "sports", sports } : { kind: "all" };
  }
  if (wire.officeIds.length && wire.areaIds.length) return null;
  if (wire.officeIds.length)
    return { kind: "offices", officeIds: unique(wire.officeIds), ...(sports ? { sports } : {}) };
  if (wire.areaIds.length)
    return { kind: "areas", areaIds: unique(wire.areaIds), ...(sports ? { sports } : {}) };
  return null;
}

const sameSet = (a: readonly string[] | undefined, b: readonly string[] | undefined): boolean => {
  const x = new Set(a ?? []);
  const y = new Set(b ?? []);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

/** Whether two selections give the same reach (order and repeats do not matter). */
export function sameReachSelection(a: ReachSelection | null, b: ReachSelection | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "all":
      return true;
    case "sports":
      return sameSet(a.sports, (b as typeof a).sports);
    case "offices":
      return (
        sameSet(a.officeIds, (b as typeof a).officeIds) && sameSet(a.sports, (b as typeof a).sports)
      );
    case "areas":
      return (
        sameSet(a.areaIds, (b as typeof a).areaIds) && sameSet(a.sports, (b as typeof a).sports)
      );
  }
}

/** What a selection still lacks to be sent: `null` when it is whole. */
export function reachSelectionProblem(
  selection: ReachSelection | null,
): "missing" | "offices" | "areas" | "sports" | null {
  if (selection === null) return "missing";
  if (selection.kind === "offices" && selection.officeIds.length === 0) return "offices";
  if (selection.kind === "areas" && selection.areaIds.length === 0) return "areas";
  if (selection.kind === "sports" && selection.sports.length === 0) return "sports";
  return null;
}
