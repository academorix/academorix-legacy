import type { ReachKind, ReachOptions, ReachSelection, SportKey } from "@academorix/oversight-api";

/*
 * The rules of the reach picker, with no React (the node test runs this file as it is): which kinds of
 * reach the caller may give, how a choice moves from one kind to another, and adding and removing a
 * place or a sport. The server decides what is allowed (`getReachOptions` says what it offers); this
 * keeps the form from building what it would refuse. The wire form is the package's
 * (`reachWireOf` / `reachSelectionOf`), applied by the picker.
 */

export const REACH_KINDS: readonly ReachKind[] = ["all", "offices", "areas", "sports"];

export const kindOf = (selection: ReachSelection | null): ReachKind | null =>
  selection === null ? null : selection.kind;

/** The kinds to offer: the ones the server accepts, in the picker's order, and the one already chosen even when it is not offered (a narrower caller editing a wider reach). */
export function offeredKinds(
  options: Pick<ReachOptions, "kinds">,
  current: ReachKind | null,
): readonly ReachKind[] {
  return REACH_KINDS.filter((k) => options.kinds.includes(k) || k === current);
}

/** The places (offices or areas) of a selection, or none for the other kinds. */
export function idsOf(selection: ReachSelection | null): readonly string[] {
  if (selection?.kind === "offices") return selection.officeIds;
  if (selection?.kind === "areas") return selection.areaIds;
  return [];
}

/** The sports of a selection (the limit of offices and areas, or the whole of `sports`). */
export function sportsOf(selection: ReachSelection | null): readonly SportKey[] {
  if (selection === null || selection.kind === "all") return [];
  return selection.sports ?? [];
}

const unique = <T>(list: readonly T[]): T[] => [...new Set(list)];

/** A selection of another kind. Moving between offices and areas keeps the sports limit; the places do not carry over. */
export function switchKind(selection: ReachSelection | null, kind: ReachKind): ReachSelection {
  const sports = sportsOf(selection);
  switch (kind) {
    case "all":
      return { kind: "all" };
    case "sports":
      return { kind: "sports", sports: [...sports] };
    case "offices":
      return { kind: "offices", officeIds: [], ...(sports.length ? { sports: [...sports] } : {}) };
    case "areas":
      return { kind: "areas", areaIds: [], ...(sports.length ? { sports: [...sports] } : {}) };
  }
}

/** Adds an office or an area to the selection; nothing past `max`, nothing twice, nothing for the other kinds. */
export function addPlace(selection: ReachSelection, id: string, max: number): ReachSelection {
  if (selection.kind === "offices") {
    const next = unique([...selection.officeIds, id]);
    return next.length > max ? selection : { ...selection, officeIds: next };
  }
  if (selection.kind === "areas") {
    const next = unique([...selection.areaIds, id]);
    return next.length > max ? selection : { ...selection, areaIds: next };
  }
  return selection;
}

export function removePlace(selection: ReachSelection, id: string): ReachSelection {
  if (selection.kind === "offices")
    return { ...selection, officeIds: selection.officeIds.filter((x) => x !== id) };
  if (selection.kind === "areas")
    return { ...selection, areaIds: selection.areaIds.filter((x) => x !== id) };
  return selection;
}

/** The selection with one more sport (the limit, or the whole of `sports`); nothing past `max`. */
export function addSport(selection: ReachSelection, sport: SportKey, max: number): ReachSelection {
  if (selection.kind === "all") return selection;
  const next = unique([...(selection.sports ?? []), sport]);
  return next.length > max ? selection : { ...selection, sports: next };
}

export function removeSport(selection: ReachSelection, sport: SportKey): ReachSelection {
  if (selection.kind === "all") return selection;
  const next = (selection.sports ?? []).filter((s) => s !== sport);
  if (selection.kind === "sports") return { ...selection, sports: next };
  const { sports: _sports, ...rest } = selection;
  return next.length ? { ...rest, sports: next } : (rest as ReachSelection);
}

/** What the person still has to choose: the kind, the places, or the sports. `null` when the selection can be sent. */
export function shortfall(selection: ReachSelection | null): "kind" | "places" | "sports" | null {
  if (selection === null) return "kind";
  if (selection.kind === "offices" && selection.officeIds.length === 0) return "places";
  if (selection.kind === "areas" && selection.areaIds.length === 0) return "places";
  if (selection.kind === "sports" && selection.sports.length === 0) return "sports";
  return null;
}

/** The ids not chosen yet, in the server's order. */
export const notYetChosen = <T extends { id: string }>(
  options: readonly T[],
  chosen: readonly string[],
): T[] => options.filter((o) => !chosen.includes(o.id));
