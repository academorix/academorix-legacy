import type {
  ChecklistPackItem,
  PlaceKind,
  VisitPackItem,
  VisitPlace,
} from "../../contracts/checklist-packs";
import type { IsoDateTime, LngLat } from "../../contracts/common";
import type { VisitRules } from "../../contracts/visit-mode";
import { assemblePack, presenceLockMayBeOn, visitKindOf } from "../checklist";
import { ApiError } from "../errors";
import { recordAudit } from "./admin-state";
import { LOCAL_NOW, type AcademyKey, type OfficialKey } from "./base";
import { basePackOf, factsOf, moduleLookup, versionOn } from "./checklist-packs";
import { fieldVisit, packItem, visitItems } from "./field-data";
import {
  allInspections,
  hiddenUntilArrival,
  inspectionLeaf,
  type InspectionRecord,
} from "./inspections-data";
import { notFound } from "./reach";
import type { Caller, FixtureRuntime } from "./runtime";
import {
  DEFAULT_RULES,
  nextCount,
  spineVisit,
  type StoredPackPin,
  type StoredSpineVisit,
} from "./spine-data";
import { revisionOf } from "./revisions";

/*
 * Helpers the inspection spine's fixture files share: errors in the contract's shape, the clock, the
 * visit a caller may know of, the pack a visit pinned, the authority's rules and an audit line.
 * Nothing here is a call of the contract.
 */

export function invalid(field: string, message: string, reason?: string): never {
  throw new ApiError("invalid_argument", message, [{ field, message }], reason);
}
export const precondition = (reason: string, message: string) =>
  new ApiError("failed_precondition", message, [], reason);

export const isDate = (d: unknown): d is string =>
  typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** The server's moment, as an instant (the fixture's clock: the device's, or a test's). */
export const nowIso = (rt: FixtureRuntime): IsoDateTime => new Date(rt.nowMs()).toISOString();

/** The authority's rules for visits: the saved values over the recommendation. */
export function rulesOf(rt: FixtureRuntime, canEdit = false): VisitRules {
  const s = rt.state.spine.rules;
  return {
    ...DEFAULT_RULES,
    ...s,
    // A lock saved before this version, or on a server that only has the simulated proof, does not hold.
    presenceLock: presenceLockMayBeOn(rt.deviceProof)
      ? (s.presenceLock ?? DEFAULT_RULES.presenceLock)
      : "off",
    deviceProof: rt.deviceProof,
    timeAccountingMonths: 12,
    revision: revisionOf(rt.state, "visit_rules"),
    canEdit,
  };
}

/** The number of a visit as the authority writes it (`NYSA-INS-2026-0412`). */
export const numberOfVisit = (world: Caller["world"], visit: Pick<InspectionRecord, "serial">) =>
  `${world.def.refs.inspection}-${visit.serial}`;

/** A visit inside the caller's reach that they may know of, or `not_found`. */
export function visitInReach(rt: FixtureRuntime, caller: Caller, id: string): InspectionRecord {
  const leaves = caller.official.leaves;
  const visit = allInspections(rt.state).find(
    (i) =>
      i.id === id &&
      leaves.includes(inspectionLeaf(i)) &&
      (caller.official.can.planInspections || !hiddenUntilArrival(i)),
  );
  if (!visit) throw notFound();
  return visit;
}

/**
 * A visit taken from its inspector (a declared conflict, a "cannot make it") is read only for them: it was given to
 * someone else or returned to the pool, so no answer, start or stamp may be written to it any more. Calls that protect a
 * person (a request for help, an urgent incident) do not use this.
 */
export function notReassigned(rt: FixtureRuntime, visit: { id: string }): void {
  if (peekSpine(rt, visit.id)?.reassignedAt)
    throw precondition(
      "visit_reassigned",
      "This visit was given to someone else: it is read only for you.",
    );
}

/** The visit's own inspector, who alone may write to it (`permission_denied` for anyone else). */
export function myVisit(rt: FixtureRuntime, id: string) {
  const caller = rt.caller("inspections");
  const visit = visitInReach(rt, caller, id);
  if (!caller.official.can.conductInspections || visit.inspector !== caller.official.key)
    throw new ApiError("permission_denied", "Only the visit's inspector can do this.");
  return { caller, visit };
}

/** The visit's own inspector or an official who reviews visits. */
export function inspectorOrReviewer(rt: FixtureRuntime, id: string) {
  const caller = rt.caller("inspections");
  const visit = visitInReach(rt, caller, id);
  const mine = caller.official.can.conductInspections && visit.inspector === caller.official.key;
  if (!mine && !caller.official.can.reviewVisits)
    throw new ApiError("permission_denied", "Your role cannot do this.");
  return { caller, visit, mine };
}

/** An official who reviews visits (the supervisor right). */
export function reviewer(rt: FixtureRuntime) {
  const caller = rt.caller("inspections");
  if (!caller.official.can.reviewVisits)
    throw new ApiError("permission_denied", "Your role cannot review visits.");
  return caller;
}

export const spineOf = (rt: FixtureRuntime, id: string): StoredSpineVisit =>
  spineVisit(rt.state.spine, id);

/** Items a follow-up re-checks with an open finding, as items of the pack. */
function recheckItems(visit: InspectionRecord): VisitPackItem[] {
  return visitItems(visit)
    .filter((i) => i.recheck)
    .map((i) => {
      const base = packItem(i.key);
      const own = moduleLookup("core")!.items.find((x) => x.key === i.key)!;
      return {
        ...own,
        key: i.id,
        moduleKey: "kind:follow_up",
        section: base.section,
        severity: i.recheck!.severity,
        type: "outcome" as const,
        onFile: false,
        onFileKey: undefined,
        recheckOf: {
          correctiveActionId: i.recheck!.id,
          severity: i.recheck!.severity,
          raisedOn: i.recheck!.raisedOn,
        },
      };
    });
}

/**
 * The pack a visit pinned, made on first need. A visit pins the version in force on its date, so an
 * old visit keeps the pack it was made with; the supervisor's changes at plan time are in `changes`.
 */
export function pinOf(rt: FixtureRuntime, caller: Caller, visit: InspectionRecord): StoredPackPin {
  const spine = rt.state.spine;
  const existing = spine.packs[visit.id];
  if (existing) return existing;
  const kind = visitKindOf(visit.kind);
  const base = basePackOf(kind);
  const version = versionOn(kind, visit.date);
  const facts = factsOf(caller.world.academy(visit.academy));
  const result = assemblePack({
    packId: base.packId,
    kind,
    slots: version.slots,
    lookup: moduleLookup,
    facts,
    version: version.version,
  });
  if (!result.ok) throw new ApiError("unavailable", "The pack could not be assembled.");
  const pin: StoredPackPin = {
    kind,
    ref: result.assembly.ref,
    proposedRef: result.assembly.ref,
    itemKeys: [
      ...recheckItems(visit).map((i) => i.key),
      ...result.assembly.items.map((i) => i.key),
    ],
    facts,
    changes: [],
    pinnedAt: caller.world.now,
  };
  spine.packs = { ...spine.packs, [visit.id]: pin };
  return pin;
}

/** The items of a pinned pack, in order: re-checks first, then the modules' items by key. */
export function itemsOfPin(pin: StoredPackPin, visit: InspectionRecord): VisitPackItem[] {
  const rechecks = new Map(recheckItems(visit).map((i) => [i.key, i]));
  const modules = pin.ref.modules.filter((m) => !m.removedBy);
  const byKey = new Map<string, ChecklistPackItem>();
  for (const m of modules)
    for (const i of moduleLookup(m.moduleKey, m.version)?.items ?? []) byKey.set(i.key, i);
  return pin.itemKeys.flatMap((k) => {
    const item = rechecks.get(k) ?? byKey.get(k);
    return item ? [item] : [];
  });
}

/** The item of a visit's pack by key, or `invalid_argument` at `itemKey`. */
export function itemOf(items: readonly ChecklistPackItem[], key: unknown): ChecklistPackItem {
  const found = items.find((i) => i.key === key);
  if (!found) invalid("itemKey", "Choose an item of this visit's checklist.");
  return found!;
}

/** What the inspector's answer of an item stands at: the last change, else met for an item on file. */
export function outcomeOfItem(
  rt: FixtureRuntime,
  visit: InspectionRecord,
  item: ChecklistPackItem,
): "met" | "not_met" | "not_seen" | "not_applicable" | null {
  const typed = spineOf(rt, visit.id).answers[item.key]?.changes.at(-1);
  if (typed) return typed.outcome;
  const legacy = fieldVisit(rt.state, visit).answers[item.key]?.answer;
  if (legacy) return legacy;
  return item.onFile ? "met" : null;
}

/** An audit line for something done on a visit: the visit's number, never a name or a reason's person. */
export function auditVisit(
  rt: FixtureRuntime,
  caller: Caller,
  visit: InspectionRecord | null,
  key: string,
): void {
  recordAudit(rt, caller, LOCAL_NOW, {
    kind: "inspection",
    what: { key },
    ...(visit
      ? { academy: visit.academy, reference: numberOfVisit(caller.world, visit) }
      : { academy: "all" as const }),
  });
}

/** A new id of a kind, the same in every run of the same demo. */
export const nextId = (rt: FixtureRuntime, prefix: string): string =>
  `${prefix}_${nextCount(rt.state.spine, prefix)}`;

/** Inspectors who declared a conflict of interest with an academy: the planner reads it. */
export function conflictedInspectors(rt: FixtureRuntime, academy: AcademyKey): Set<OfficialKey> {
  const all = allInspections(rt.state);
  return new Set(
    rt.state.spine.exceptions
      .filter(
        (e) =>
          e.kind === "conflict" && all.find((i) => i.id === e.inspectionId)?.academy === academy,
      )
      .map((e) => e.inspector),
  );
}

/** How many of an academy's latest visits one inspector made in a row (visits done, newest first). */
export function inARowOf(rt: FixtureRuntime, academy: AcademyKey, inspector: OfficialKey): number {
  const done = allInspections(rt.state)
    .filter((i) => i.academy === academy && i.status === "done")
    .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
  let n = 0;
  for (const i of done) {
    if (i.inspector !== inspector) break;
    n += 1;
  }
  return n;
}

/** The spine's record of a visit when it has one: a read never makes it. */
export const peekSpine = (rt: FixtureRuntime, id: string): StoredSpineVisit | undefined =>
  rt.state.spine.visits[id];

/** The branch's place: a ring around the pin, about 70 metres across, as the phone checks it offline. */
export function placeOf(
  rt: FixtureRuntime,
  visit: Pick<InspectionRecord, "academy" | "branch">,
  world: Caller["world"],
): VisitPlace {
  const academyKey: AcademyKey = visit.academy;
  const branch =
    world.academy(academyKey).branches[visit.branch] ?? world.academy(academyKey).branches[0]!;
  const [x, y] = branch.at;
  const dx = 0.0004;
  const dy = 0.00035;
  const outline: LngLat[] = [
    [x - dx, y - dy],
    [x + dx, y - dy],
    [x + dx, y + dy],
    [x - dx, y + dy],
  ];
  const kind: PlaceKind =
    academyKey === "trail" ? "session" : academyKey === "dunes" ? "appointment" : "fixed";
  return {
    kind,
    at: branch.at,
    outline,
    marginM: rulesOf(rt).placeMarginMeters,
    label: branch.name,
  };
}
