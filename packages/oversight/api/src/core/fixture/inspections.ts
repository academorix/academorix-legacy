import type { InspectionKind, TextRef } from "../../contracts/common";
import type {
  InspectionKindOption,
  InspectionRow,
  InspectionsApi,
  InspectionsView,
  PlanWarning,
  RiskLevel,
  RiskRow,
  VisitKindOption,
} from "../../contracts/inspections";
import {
  INSPECTION_ASSUMPTIONS,
  VISIT_KINDS,
  VISIT_KIND_RULES,
  type VisitKind,
} from "../../contracts/visit-kinds";
import { assemblePack, isPlannableKind, legacyKindOf, visitKindOf } from "../checklist";
import { ApiError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { basePackOf, factsOf, moduleLookup, versionOn } from "./checklist-packs";
import { auditVisit, conflictedInspectors, inARowOf, rulesOf } from "./spine";
import type { StoredPackPin } from "./spine-data";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import {
  ACADEMY_STANDING,
  CHECKLIST,
  LEAF_OFFICE,
  LOCAL_NOW,
  LOCAL_TODAY,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import { caseIdOf, casesOfAcademy } from "./cases";
import {
  allInspections,
  BRANCH_CLOSURES,
  hiddenUntilArrival,
  inspectionLeaf,
  INSPECTOR_LEAVE,
  lastInspectionOf,
  nextInspectionOf,
  nextInspectionSerial,
  VISIT_MINUTES,
  type InspectionRecord,
  type StoredInspection,
} from "./inspections-data";
import { academyInReach, addDays, gateFailed, inReach } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World, WorldOfficial } from "./world";

/*
 * INSPECTIONS domain on sample data. A visit belongs to the area of its branch: the calendar is
 * cut to the caller's reach, then to the scope asked for. An unannounced visit still to come is
 * shown only to officials who plan inspections.
 */

/** The kinds a visit can be planned as, and what each means for the academy. */
const KINDS: readonly InspectionKindOption[] = [
  { kind: "planned", noticeWorkingDays: 5, noticeToAcademy: true, consequenceKey: "planned" },
  {
    kind: "unannounced",
    noticeWorkingDays: 0,
    noticeToAcademy: false,
    consequenceKey: "unannounced",
  },
  { kind: "follow_up", noticeWorkingDays: 2, noticeToAcademy: true, consequenceKey: "follow_up" },
  { kind: "thematic", noticeWorkingDays: null, noticeToAcademy: true, consequenceKey: "thematic" },
];

/** The nine kinds of visit, each with its notice rule, as a supervisor can plan them (never `mystery`). */
const VISIT_KIND_OPTIONS: readonly VisitKindOption[] = VISIT_KINDS.filter(isPlannableKind).map(
  (kind): VisitKindOption => ({
    kind,
    notice: VISIT_KIND_RULES[kind].notice,
    noticeWorkingDays: VISIT_KIND_RULES[kind].noticeWorkingDays,
    noticeToAcademy: VISIT_KIND_RULES[kind].notice !== "unannounced",
    consequenceKey: kind,
  }),
);

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const open = (i: InspectionRecord) => i.status !== "done" && i.status !== "cancelled";

function onLeave(inspector: OfficialKey, date: string) {
  const l = INSPECTOR_LEAVE.find(
    (x) => x.inspector === inspector && date >= x.from && date <= x.to,
  );
  return l ? { from: l.from, to: l.to } : undefined;
}

const closedThatDay = (i: Pick<InspectionRecord, "academy" | "branch" | "date">) =>
  BRANCH_CLOSURES.some(
    (c) => c.academy === i.academy && c.branch === i.branch && c.date === i.date,
  );

/** Another visit of the same inspector that overlaps this one. */
const clashes = (all: readonly InspectionRecord[], i: InspectionRecord) =>
  all.filter(
    (o) =>
      o.id !== i.id &&
      open(o) &&
      o.inspector === i.inspector &&
      o.date === i.date &&
      Math.abs(minutes(o.time) - minutes(i.time)) < VISIT_MINUTES,
  );

function problemOf(
  all: readonly InspectionRecord[],
  i: InspectionRecord,
): InspectionRow["problem"] {
  if (!open(i) || i.date < LOCAL_TODAY) return undefined;
  if (onLeave(i.inspector, i.date)) return "inspector_on_leave";
  if (clashes(all, i).length) return "clash";
  return closedThatDay(i) ? "branch_closed" : undefined;
}

export const inspectionNumber = (world: World, i: Pick<InspectionRecord, "serial">) =>
  `${world.def.refs.inspection}-${i.serial}`;

export function inspectionRow(
  world: World,
  i: InspectionRecord,
  all: readonly InspectionRecord[],
): InspectionRow {
  const a = world.academy(i.academy);
  const branch = a.branches[i.branch]!;
  return {
    id: i.id,
    number: inspectionNumber(world, i),
    academy: { id: a.id, name: a.name },
    branch,
    officeId: world.officeOf[LEAF_OFFICE[inspectionLeaf(i)]].id,
    kind: i.kind,
    visitKind: i.visitKind ?? visitKindOf(i.kind),
    // The visit keeps the version of its kind's pack in force on its day.
    packVersion: versionOn(i.visitKind ?? visitKindOf(i.kind), i.date).version,
    date: i.date,
    time: i.time,
    inspector: world.officialRef(i.inspector),
    status: i.status,
    findings: i.findings ?? {},
    findingsTotal: Object.values(i.findings ?? {}).reduce((n, c) => n + (c ?? 0), 0),
    noticeToAcademy: i.noticeToAcademy,
    plannedBy: i.plannedBy ? world.officialRef(i.plannedBy) : undefined,
    problem: problemOf(all, i),
  };
}

/** The visits a caller may see in a set of areas. */
export function visibleInspections(
  caller: Caller,
  leaves: readonly LeafSlot[],
  state: FixtureState,
): InspectionRecord[] {
  return allInspections(state).filter(
    (i) =>
      leaves.includes(inspectionLeaf(i)) &&
      (caller.official.can.planInspections || !hiddenUntilArrival(i)),
  );
}

/** Inspectors who may be sent somewhere: the role, and the place inside their reach. */
function inspectorsFor(world: World, leaves: readonly LeafSlot[]): WorldOfficial[] {
  return world.officials.filter(
    (o) => o.role === "inspector" && leaves.some((l) => o.leaves.includes(l)),
  );
}

/** The inspectors of the sample world cover a neighbouring office as well as their own. */
const COVERS: Partial<Record<OfficialKey, readonly LeafSlot[]>> = { inspector_b: ["a1"] };
const covers = (o: WorldOfficial, leaf: LeafSlot) =>
  o.leaves.includes(leaf) || Boolean(COVERS[o.key]?.includes(leaf));

/** A working day `n` working days before a date (Monday to Friday). */
function workingDaysBefore(date: string, n: number): string {
  let d = date;
  for (let left = n; left > 0;) {
    d = addDays(d, -1);
    const day = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d;
}

interface RiskSeed {
  academy: AcademyKey;
  level: RiskLevel;
  reasons: readonly TextRef[];
}

/** "Due by risk": the first three are the board's, in its order. */
const RISK: readonly RiskSeed[] = [
  {
    academy: "falcons",
    level: "high",
    reasons: [
      { key: "below_ratio_weeks", params: { weeks: 3 } },
      { key: "actions_overdue", params: { count: 2 } },
    ],
  },
  {
    academy: "karate",
    level: "high",
    reasons: [{ key: "gate_failed" }, { key: "measure_in_force" }, { key: "appeal_open" }],
  },
  {
    academy: "volleyball",
    level: "high",
    reasons: [
      { key: "report_late", params: { days: 9 } },
      { key: "evidence_verified", params: { pct: 41 } },
    ],
  },
  {
    academy: "football_portal",
    level: "medium",
    reasons: [{ key: "notice_ended_no_reply" }, { key: "self_declared", params: { count: 9 } }],
  },
  {
    academy: "trail",
    level: "medium",
    reasons: [{ key: "licence_expiring", params: { days: 12 } }],
  },
  {
    academy: "ace_tennis",
    level: "medium",
    reasons: [
      { key: "open_findings", params: { count: 2 } },
      { key: "training_renewal_overdue", params: { count: 1 } },
    ],
  },
];

export const riskOf = (academy: AcademyKey) => RISK.find((r) => r.academy === academy);

function check(condition: boolean, field: string, message: string) {
  if (!condition) throw new ApiError("invalid_argument", message, [{ field, message }]);
}

export function inspectionsFixture(rt: FixtureRuntime): InspectionsApi {
  return {
    listInspections: ({ from, to, scope, inspectorId, kind, visitKind }) =>
      rt.read("listInspections", (): InspectionsView => {
        const caller = rt.caller("inspections");
        const { world, official } = caller;
        const leaves = rt.leavesFor(caller, scope);
        const isDate = (d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
        check(isDate(from), "from", "A date is required.");
        check(isDate(to) && to >= from, "to", "A date on or after the first day.");
        check(
          visitKind === undefined || VISIT_KINDS.includes(visitKind),
          "visitKind",
          "Choose a kind of visit.",
        );
        const all = allInspections(rt.state);
        const inPeriod = visibleInspections(caller, leaves, rt.state).filter(
          (i) => i.date >= from && i.date <= to,
        );
        const rows = inPeriod.map((i) => inspectionRow(world, i, all));
        // Oldest first: by day, then by time (the id breaks a tie), so a screen never orders them.
        const items = rows
          .filter(
            (r) =>
              (!inspectorId || r.inspector.id === inspectorId) &&
              (!kind || r.kind === kind) &&
              (!visitKind || r.visitKind === visitKind),
          )
          .sort(
            (a, b) =>
              a.date.localeCompare(b.date) ||
              a.time.localeCompare(b.time) ||
              a.id.localeCompare(b.id),
          );
        // One entry per thing to sort out: a clash names both visits once.
        const seen = new Set<string>();
        const problems: InspectionsView["problems"][number][] = [];
        for (const r of rows) {
          if (!r.problem || seen.has(r.id)) continue;
          const record = all.find((i) => i.id === r.id)!;
          const others = r.problem === "clash" ? clashes(all, record).map((o) => o.id) : [];
          for (const id of [r.id, ...others]) seen.add(id);
          problems.push({
            kind: r.problem,
            date: r.date,
            inspector: r.inspector,
            inspectionIds: [r.id, ...others],
            leave:
              r.problem === "inspector_on_leave" ? onLeave(record.inspector, r.date) : undefined,
          });
        }
        return {
          from,
          to,
          today: LOCAL_TODAY,
          items,
          summary: {
            total: rows.length,
            done: rows.filter((r) => r.status === "done").length,
            today: rows.filter((r) => r.date === LOCAL_TODAY).length,
            unannounced: rows.filter((r) => r.kind === "unannounced").length,
          },
          problems,
          inspectors: inspectorsFor(world, official.leaves).map((o) => ({
            inspector: world.officialRef(o.key),
            officeIds: o.officeIds,
            // Every visit of theirs in the period, wherever it is: a load is not a place.
            visits: all.filter((i) => i.inspector === o.key && i.date >= from && i.date <= to)
              .length,
            onSiteNow: all.some((i) => i.inspector === o.key && i.status === "on_site"),
            leave: INSPECTOR_LEAVE.filter(
              (l) => l.inspector === o.key && l.to >= from && l.from <= to,
            ).map(({ from: f, to: t }) => ({ from: f, to: t })),
          })),
          canPlan: official.can.planInspections,
        };
      }),

    getInspectionPlanOptions: ({ academyId }) =>
      rt.read("getInspectionPlanOptions", () => {
        const caller = rt.caller();
        const { world, official } = caller;
        if (!official.can.planInspections)
          throw new ApiError("permission_denied", "Your role cannot plan an inspection.");
        const a = academyInReach(caller, academyId);
        const all = allInspections(rt.state);
        const cases = casesOfAcademy(caller, a.key, rt.state).filter((c) => !c.closed);
        const withMeasure = cases.find((c) => c.measure);
        const standing = ACADEMY_STANDING[a.key];
        const last = lastInspectionOf(a.key);
        const month = LOCAL_TODAY.slice(0, 7);
        return {
          revision: revisionOf(rt.state, `plan:${a.key}`),
          academy: { id: a.id, name: a.name },
          today: LOCAL_TODAY,
          standing: {
            band: a.band,
            score: a.score,
            gateFailed: gateFailed(a),
            licenceStatus: a.licence.status,
            measure:
              a.licence.status === "paused" || a.licence.status === "suspended"
                ? {
                    kind: a.licence.status === "paused" ? "pause_new_members" : "suspension",
                    until: withMeasure?.measure?.until ?? a.licence.date ?? LOCAL_TODAY,
                    caseId: withMeasure ? caseIdOf(world, withMeasure.seed) : undefined,
                  }
                : undefined,
            appealDecisionDue: cases.find((c) => c.seed.appeal?.decisionDue)?.seed.appeal
              ?.decisionDue,
            risk: riskOf(a.key)?.reasons,
          },
          branches: a.branches.map((b, n) => {
            const here = all.filter((i) => i.academy === a.key && i.branch === n);
            const done = here.filter((i) => i.status === "done");
            const next = here.find((i) => open(i) && i.date >= LOCAL_TODAY);
            return {
              id: b.id,
              name: b.name,
              areaId: b.areaId,
              officeId:
                world.officeOf[LEAF_OFFICE[inspectionLeaf({ academy: a.key, branch: n })]].id,
              lastInspected: done[done.length - 1]?.date ?? null,
              planned: next ? { id: next.id, date: next.date, time: next.time } : null,
              closedOn: BRANCH_CLOSURES.filter((c) => c.academy === a.key && c.branch === n).map(
                (c) => ({ date: c.date, reasonKey: c.reason }),
              ),
            };
          }),
          kinds: KINDS,
          visitKinds: VISIT_KIND_OPTIONS,
          rotation: {
            maxInARow: rulesOf(rt).maxVisitsPerInspectorInARow,
            enforced: INSPECTION_ASSUMPTIONS.inARowEnforced,
          },
          inspectors: world.officials
            .filter(
              (o) =>
                o.role === "inspector" &&
                a.branches.some((_, n) => covers(o, inspectionLeaf({ academy: a.key, branch: n }))),
            )
            .map((o) => ({
              inspector: world.officialRef(o.key),
              officeIds: o.officeIds,
              ...(conflictedInspectors(rt, a.key).has(o.key) ? { conflict: true } : {}),
              inARow: inARowOf(rt, a.key, o.key),
              visits: all
                .filter((i) => i.inspector === o.key && open(i) && i.date >= LOCAL_TODAY)
                .map((i) => ({
                  id: i.id,
                  date: i.date,
                  time: i.time,
                  areaId: world.areaOf[inspectionLeaf(i)].id,
                })),
              leave: INSPECTOR_LEAVE.filter(
                (l) => l.inspector === o.key && l.to >= LOCAL_TODAY,
              ).map(({ from, to }) => ({ from, to })),
              visitsThisMonth: all.filter((i) => i.inspector === o.key && i.date.startsWith(month))
                .length,
            })),
          openFindings: (["critical", "major", "minor"] as const)
            .filter((s) => (standing.findings[s] ?? 0) > 0)
            .map((severity) => ({
              severity,
              count: standing.findings[severity]!,
              raisedOn: last?.date ?? LOCAL_TODAY,
              caseId: withMeasure ? caseIdOf(world, withMeasure.seed) : undefined,
            })),
          checklist: {
            packVersion: "3",
            items: CHECKLIST.items,
            onFile: CHECKLIST.onFile,
            onSite: CHECKLIST.items - CHECKLIST.onFile,
          },
          visitMinutes: VISIT_MINUTES,
        };
      }),

    planInspection: (input) =>
      rt.write("planInspection", input.idempotencyKey, () => {
        const caller = rt.caller();
        const { world, official } = caller;
        if (!official.can.planInspections)
          throw new ApiError("permission_denied", "Your role cannot plan an inspection.");
        const a = academyInReach(caller, input.academyId);
        checkRevision(rt.state, `plan:${a.key}`, input.revision);
        const branch = a.branches.findIndex((b) => b.id === input.branchId);
        check(branch >= 0, "branchId", "Choose a branch of this academy.");
        // The kind of visit (nine) picks the pack; the older kind is still accepted and read as one of the nine.
        let visitKind: VisitKind | undefined;
        let option: InspectionKindOption | undefined;
        if (input.visitKind !== undefined) {
          check(VISIT_KINDS.includes(input.visitKind), "visitKind", "Choose a kind of visit.");
          check(
            isPlannableKind(input.visitKind),
            "visitKind",
            "A mystery visit is planned with its own call.",
          );
          visitKind = input.visitKind;
          const rule = VISIT_KIND_RULES[visitKind];
          option = {
            kind: legacyKindOf(visitKind),
            noticeWorkingDays: rule.noticeWorkingDays,
            noticeToAcademy: rule.notice !== "unannounced",
            consequenceKey: visitKind,
          };
        } else {
          option = KINDS.find((k) => k.kind === input.kind);
          check(Boolean(option), "kind", "Choose a kind of visit.");
        }
        if (input.notice !== undefined) {
          check(
            input.notice === "announced" || input.notice === "unannounced",
            "notice",
            "Choose whether the academy is told.",
          );
          check(
            Boolean(visitKind && VISIT_KIND_RULES[visitKind].notice === "either"),
            "notice",
            "This kind of visit sets whether the academy is told.",
          );
          option = { ...option!, noticeToAcademy: input.notice === "announced" };
        }
        check(/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? ""), "date", "A date is required.");
        check(input.date >= LOCAL_TODAY, "date", "The date is in the past.");
        check(/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time ?? ""), "time", "A time is required.");
        check(
          input.date > LOCAL_TODAY || input.time > LOCAL_NOW.slice(11, 16),
          "time",
          "The time is in the past.",
        );
        const leaf = inspectionLeaf({ academy: a.key, branch });
        const inspector = world.officials.find(
          (o) => o.id === input.inspectorId && o.role === "inspector" && covers(o, leaf),
        );
        check(Boolean(inspector), "inspectorId", "Choose an inspector who covers this branch.");
        if (a.licence.status === "applicant")
          throw new ApiError(
            "failed_precondition",
            "An applicant is visited through its application.",
            [],
            "no_licence_yet",
          );
        const all = allInspections(rt.state);
        if (conflictedInspectors(rt, a.key).has(inspector!.key))
          throw new ApiError(
            "failed_precondition",
            "The inspector declared a conflict of interest with this academy.",
            [],
            "conflict_of_interest",
          );
        const inARow = inARowOf(rt, a.key, inspector!.key);
        const warnings: PlanWarning[] = [];
        if (inARow >= rulesOf(rt).maxVisitsPerInspectorInARow) {
          if (visitKind && INSPECTION_ASSUMPTIONS.inARowEnforced)
            throw new ApiError(
              "failed_precondition",
              "This inspector made the last visits here: choose another.",
              [],
              "too_many_in_a_row",
            );
          warnings.push("same_inspector_in_a_row");
        }
        const record: StoredInspection = {
          id: `ins_plan_${rt.state.plannedInspections.length + 1}`,
          serial: nextInspectionSerial(rt.state),
          academy: a.key,
          branch,
          kind: (visitKind ? legacyKindOf(visitKind) : input.kind) as InspectionKind,
          ...(visitKind ? { visitKind } : {}),
          date: input.date,
          time: input.time,
          inspector: inspector!.key,
          noticeToAcademy: option!.noticeToAcademy,
          plannedBy: official.key,
          plannedAt: LOCAL_NOW,
        };
        if (onLeave(record.inspector, record.date))
          throw new ApiError(
            "failed_precondition",
            "The inspector is on leave that day.",
            [],
            "inspector_on_leave",
          );
        if (clashes(all, { ...record, status: "planned" }).length)
          throw new ApiError(
            "failed_precondition",
            "The inspector has another visit at that time.",
            [],
            "inspector_busy",
          );
        // The pack is pinned at plan time: the proposal from the academy's facts, and a supervisor's changes with reasons.
        let pin: StoredPackPin | undefined;
        if (visitKind) {
          const changes = input.modules ?? {};
          for (const list of [changes.add ?? [], changes.remove ?? []])
            check(Array.isArray(list), "modules", "A list of modules is expected.");
          for (const c of [...(changes.add ?? []), ...(changes.remove ?? [])])
            if (typeof c?.reason === "string") refuseAPerson("reason", c.reason);
          const base = basePackOf(visitKind);
          const facts = factsOf(a);
          // The version in force on the day of the visit: the visit keeps it for ever.
          const packVersion = versionOn(visitKind, input.date);
          const slots = packVersion.slots;
          const proposed = assemblePack({
            packId: base.packId,
            kind: visitKind,
            slots,
            lookup: moduleLookup,
            facts,
            version: packVersion.version,
          });
          const made = assemblePack({
            packId: base.packId,
            kind: visitKind,
            slots,
            lookup: moduleLookup,
            facts,
            add: changes.add,
            remove: changes.remove,
            by: official.id,
            version: packVersion.version,
          });
          if (!proposed.ok || !made.ok) {
            const refusal = made.ok ? undefined : made;
            throw new ApiError(
              "invalid_argument",
              refusal?.message ?? "The pack could not be assembled.",
              [{ field: refusal?.field ?? "modules", message: refusal?.message ?? "" }],
              refusal && "refusal" in refusal && refusal.refusal !== "reason_invalid"
                ? refusal.refusal
                : undefined,
            );
          }
          pin = {
            kind: visitKind,
            ref: made.assembly.ref,
            proposedRef: proposed.assembly.ref,
            itemKeys: made.assembly.items.map((i) => i.key),
            facts,
            changes: made.assembly.ref.modules.filter((m) => m.addedBy || m.removedBy),
            pinnedAt: world.now,
          };
          rt.state.spine.packs = { ...rt.state.spine.packs, [record.id]: pin };
        }
        rt.state.plannedInspections = [...rt.state.plannedInspections, record];
        bumpRevision(rt.state, `plan:${a.key}`);
        const now = allInspections(rt.state);
        if (pin?.changes.length)
          auditVisit(rt, caller, now.find((i) => i.id === record.id) ?? null, "visit_pack_changed");
        const measure = a.licence.status === "paused" || a.licence.status === "suspended";
        const inCase = casesOfAcademy(caller, a.key, rt.state).find((c) => !c.closed && c.measure);
        return {
          inspection: inspectionRow(
            world,
            now.find((i) => i.id === record.id)!,
            now,
          ),
          noticeToAcademy: record.noticeToAcademy,
          academyToldOn:
            record.noticeToAcademy && option!.noticeWorkingDays
              ? [workingDaysBefore(record.date, option!.noticeWorkingDays), LOCAL_TODAY].sort()[1]
              : undefined,
          measureInForce: measure,
          addedToCaseId: measure && inCase ? caseIdOf(world, inCase.seed) : undefined,
          branchClosed: closedThatDay(record),
          ...(pin
            ? {
                visitKind: pin.kind,
                pack: pin.ref,
                proposedPack: pin.proposedRef,
                changedModules: pin.changes,
              }
            : {}),
          ...(warnings.length ? { warnings } : {}),
        };
      }),

    getRiskList: ({ scope } = {}) =>
      rt.read("getRiskList", (): RiskRow[] => {
        const caller = rt.caller("inspections");
        const { world, official } = caller;
        const leaves = rt.leavesFor(caller, scope);
        // The risk list is worked out from figures: on the first day there are none.
        if (rt.state.shows.firstRun) return [];
        return RISK.map((r) => ({ r, a: world.academy(r.academy) }))
          .filter(({ a }) => leaves.includes(a.leaf) && inReach(caller, a))
          .map(({ r, a }) => {
            const next = nextInspectionOf(rt.state, a.key, official.can.planInspections);
            return {
              academy: { id: a.id, name: a.name },
              areaId: a.areaId,
              officeId: a.officeId,
              level: r.level,
              reasons: r.reasons,
              lastInspected: lastInspectionOf(a.key)?.date ?? null,
              next: next ? { id: next.id, date: next.date, time: next.time } : null,
              canPlan: official.can.planInspections && a.licence.status !== "applicant",
            };
          });
      }),
  };
}
