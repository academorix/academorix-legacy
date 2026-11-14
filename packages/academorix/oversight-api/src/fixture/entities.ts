import type { FindingSeverity } from "../contracts/common";
import type {
  AcademyEntity,
  AlertEntity,
  EntitiesApi,
  EntityRef,
  EntityView,
  InspectionEntity,
  PlaceEntity,
} from "../contracts/entities";
import { ApiError } from "../core/errors";
import {
  ACADEMY_STANDING,
  LEAF_OFFICE,
  OFFICES,
  PILLAR_POINTS,
  PILLARS,
  PLANNED_INSPECTION,
  type LeafSlot,
} from "./base";
import { figuresOf } from "./figures";
import { academyRow, namedIn, participationOf } from "./map";
import { INSPECTIONS_TODAY, TOP_ALERTS, wholeOffices } from "./overview";
import { privacyFor } from "./privacy";
import type { Caller, FixtureRuntime } from "./runtime";
import type { WorldAcademy } from "./world";

/*
 * ENTITIES domain on sample data: the summary a drawer shows. Outside the caller's reach, or of
 * a kind their role may not see, an entity is `not_found`, the same as one that does not exist.
 */

const notFound = () => new ApiError("not_found", "Not found.");

const sum = (f: Partial<Record<FindingSeverity, number>>) =>
  (f.critical ?? 0) + (f.major ?? 0) + (f.minor ?? 0);

/** The day a provisional academy's score arrives: 90 days of data. */
function scoreOn(now: string, daysOfData: number): string {
  const d = new Date(`${now.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (90 - daysOfData));
  return d.toISOString().slice(0, 10);
}

/** An academy is in reach when its main branch, or any branch, is in an area the caller sees. */
function inReach({ world, official }: Caller, a: WorldAcademy): boolean {
  const areas = official.leaves.map((l) => world.areaOf[l].id);
  return official.leaves.includes(a.leaf) || a.branches.some((b) => areas.includes(b.areaId));
}

function academy(caller: Caller, id: string): AcademyEntity {
  const { world, official } = caller;
  const a = world.academies.find((x) => x.id === id);
  if (!a || !inReach(caller, a)) throw notFound();
  const p = privacyFor(world.profile);
  const standing = ACADEMY_STANDING[a.key];
  const points = PILLAR_POINTS[a.key];
  const today = INSPECTIONS_TODAY.filter((i) => i.academy === a.key);
  const upcoming = today.find((i) => i.status === "next" || i.status === "on_site");
  const planned = PLANNED_INSPECTION.academy === a.key ? PLANNED_INSPECTION : null;
  const alerts = TOP_ALERTS.filter(
    (x) => x.academy === a.key && (!x.safeguarding || official.can.viewSafeguardingByAcademy),
  );
  const done = today.find((i) => i.status === "done");
  return {
    kind: "academy",
    academy: { id: a.id, name: a.name },
    areaId: a.areaId,
    officeId: a.officeId,
    place: a.place,
    sports: a.sports,
    athletes: a.athletes === null ? null : p.count(a.athletes),
    branches: a.branches,
    reportsThrough: a.reportsThrough,
    selfDeclared: Boolean(a.selfDeclared),
    licence: a.licence,
    band: a.band,
    score: a.score,
    provisional:
      a.band === "provisional" && a.daysOfData !== undefined
        ? { daysOfData: a.daysOfData, scoreOn: scoreOn(world.now, a.daysOfData) }
        : undefined,
    figuresFrom: a.figuresFrom,
    pillars: points
      ? PILLARS.map((pillar, i) => ({
          key: pillar.key,
          points: points.points[i]!,
          weight: pillar.weight,
          gateFailed: points.gate === pillar.key,
        }))
      : null,
    staff: standing.staff,
    open: {
      findings: sum(standing.findings),
      cases: standing.cases,
      requests: official.can.sections.includes("requests") ? standing.requests : 0,
      alerts: alerts.length,
    },
    // One academy is always below the office level: a band, never the number.
    incidents12Months: p.banded(standing.incidents12Months, false),
    incidentsByKind: (() => {
      const n = standing.incidents12Months;
      const injury = Math.round(n * 0.67);
      const illness = Math.round(n * 0.2);
      const nearMiss = Math.max(0, Math.min(n - injury - illness, Math.round(n * 0.13)));
      return {
        injury: p.banded(injury, false),
        illness: p.banded(illness, false),
        behaviour: p.banded(Math.max(0, n - injury - illness - nearMiss), false),
        nearMiss: p.banded(nearMiss, false),
      };
    })(),
    lastInspection: standing.lastInspection
      ? {
          id: done?.id,
          date: standing.lastInspection.date,
          findings: standing.lastInspection.findings,
        }
      : null,
    nextInspection: upcoming
      ? { id: upcoming.id, date: world.now.slice(0, 10), time: upcoming.time, kind: upcoming.kind }
      : planned
        ? { id: planned.id, date: planned.date, time: planned.time, kind: planned.kind }
        : null,
    related: [
      { kind: "area", id: a.areaId },
      { kind: "office", id: a.officeId },
      ...alerts.map((x) => ({ kind: "alert" as const, id: x.id })),
      ...today.map((i) => ({ kind: "inspection" as const, id: i.id })),
      ...(planned ? [{ kind: "inspection" as const, id: planned.id }] : []),
    ],
    can: {
      openPage: official.can.sections.includes("academies"),
      planInspection: official.can.planInspections && a.licence.status !== "applicant",
      requestRecords: official.can.requestRecords && a.licence.status !== "applicant",
    },
  };
}

function place(caller: Caller, kind: "area" | "office", id: string): PlaceEntity {
  const { world, official } = caller;
  const office = OFFICES.find((o) => world.officeOf[o].id === id);
  const area = world.profile.areas.find((a) => a.id === id);
  if (kind === "office" ? !office : !area) throw notFound();
  const leaves = world.leavesOf(id);
  if (!leaves?.length || !leaves.every((l) => official.leaves.includes(l))) throw notFound();
  const p = privacyFor(world.profile);
  const f = figuresOf(leaves);
  const safety = (n: number) => p.banded(n, wholeOffices(leaves));
  const named = [
    ...new Map(leaves.flatMap((l) => namedIn(world, l)).map((a) => [a.id, a])).values(),
  ];
  const centreOf = (list: readonly LeafSlot[]) =>
    [0, 1].map((i) => list.reduce((n, l) => n + world.areaOf[l].centre[i]!, 0) / list.length) as [
      number,
      number,
    ];
  return {
    kind,
    id,
    name: office ? world.officeOf[office].name : area!.name,
    level: office ? undefined : area!.level,
    officeId:
      office || new Set(leaves.map((l) => LEAF_OFFICE[l])).size > 1
        ? undefined
        : world.officeOf[LEAF_OFFICE[leaves[0]!]].id,
    areaIds: office ? world.officeOf[office].areaIds : undefined,
    centre: office ? centreOf(leaves) : area!.centre,
    figures: {
      academies: f.academies,
      licensed: f.licensed,
      expiringIn30Days: f.expiringIn30Days,
      athletes: p.count(f.athletes),
      bands: { ...f.bands, provisional: f.provisional },
      medianScore: f.median,
      staffVerifiedPct: Math.round((f.staff.verified / Math.max(1, f.staff.of)) * 100),
      openAlerts: f.alerts.serious + f.alerts.warning + f.alerts.info,
      inspectionsDue: f.inspections.thisMonth - f.inspections.done,
      openFindings: f.findings.critical + f.findings.major + f.findings.minor,
      openCases: f.cases.notice + f.cases.warning + f.cases.fineReference + f.cases.measure,
      incidents30Days: safety(
        f.incidents.injury + f.incidents.illness + f.incidents.behaviour + f.incidents.nearMiss,
      ),
      concerns30Days: safety(f.concerns30Days),
    },
    participation: participationOf(world, leaves),
    academies: { items: named.slice(0, 5).map((a) => academyRow(caller, a)), total: f.academies },
  };
}

function alert(caller: Caller, id: string): AlertEntity {
  const { world, official } = caller;
  const seed = TOP_ALERTS.find((a) => a.id === id);
  if (!seed || !official.can.sections.includes("alerts")) throw notFound();
  const leaf = seed.academy ? world.academy(seed.academy).leaf : seed.leaf!;
  if (!official.leaves.includes(leaf)) throw notFound();
  const restricted = Boolean(seed.safeguarding) && !official.can.viewSafeguardingByAcademy;
  // A restricted alert has nothing more to open: the official knows only that it exists.
  if (restricted) throw notFound();
  const manage = official.can.manageAlerts;
  return {
    kind: "alert",
    id: seed.id,
    level: seed.level,
    signal: seed.signal,
    academy: seed.academy ? world.academyRef(seed.academy) : null,
    areaId: world.areaOf[leaf].id,
    params: seed.params(world),
    since: world.at(seed.since),
    restricted: false,
    assignedTo: null,
    related: [
      ...(seed.academy ? [{ kind: "academy" as const, id: world.academy(seed.academy).id }] : []),
      { kind: "area" as const, id: world.areaOf[leaf].id },
    ],
    can: {
      acknowledge: manage,
      planInspection: official.can.planInspections && Boolean(seed.academy),
      openCase: official.can.issueCaseSteps && Boolean(seed.academy),
      dismiss: manage,
    },
  };
}

function inspection(caller: Caller, id: string): InspectionEntity {
  const { world, official } = caller;
  const today = INSPECTIONS_TODAY.find((i) => i.id === id);
  const planned = PLANNED_INSPECTION.id === id ? PLANNED_INSPECTION : null;
  const seed = today ?? planned;
  if (!seed) throw notFound();
  const a = world.academy(seed.academy);
  if (!inReach(caller, a)) throw notFound();
  const branch = a.branches[0]!;
  return {
    kind: "inspection",
    id: seed.id,
    academy: { id: a.id, name: a.name },
    branch,
    inspectionKind: seed.kind,
    date: today ? world.now.slice(0, 10) : planned!.date,
    time: seed.time,
    inspector: world.officialRef(seed.inspector),
    status: today ? today.status : "planned",
    findings: today?.findings ?? {},
    checklist: planned
      ? planned.checklist
      : { items: 32, onFile: today?.kind === "follow_up" ? 30 : 18 },
    related: [
      { kind: "academy", id: a.id },
      { kind: "area", id: branch.areaId },
    ],
  };
}

export function entitiesFixture(rt: FixtureRuntime): EntitiesApi {
  return {
    getEntity: (ref: EntityRef) =>
      rt.read("getEntity", (): EntityView => {
        // A drawer opens from any section, so the kind, not a section, decides who may see it.
        const caller = rt.caller();
        switch (ref.kind) {
          case "academy":
            return academy(caller, ref.id);
          case "area":
          case "office":
            return place(caller, ref.kind, ref.id);
          case "alert":
            return alert(caller, ref.id);
          case "inspection":
            return inspection(caller, ref.id);
          default:
            throw notFound();
        }
      }),
  };
}
