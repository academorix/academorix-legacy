import type {
  AcademyEntity,
  AlertEntity,
  EntitiesApi,
  EntityRef,
  EntityView,
  InspectionEntity,
  PlaceEntity,
} from "../contracts/entities";
import { pillarsOf } from "./academies";
import { ACADEMY_STANDING, LEAF_OFFICE, LOCAL_TODAY, OFFICES, type LeafSlot } from "./base";
import { caseEntity, caseIdOf, casesOfAcademy } from "./cases";
import { caseFigures, openCasesOf } from "./cases-data";
import { figuresOf } from "./figures";
import { inspectionNumber, visibleInspections } from "./inspections";
import {
  allInspections,
  checklistOf,
  hiddenUntilArrival,
  inspectionFigures,
  inspectionLeaf,
  lastInspectionOf,
  nextInspectionOf,
} from "./inspections-data";
import { academyRow, namedIn, participationOf } from "./map";
import { TOP_ALERTS, wholeOffices } from "./overview";
import { privacyFor } from "./privacy";
import { academyInReach, inReach, notFound, scoreOn, sumFindings as sum } from "./reach";
import { openRequests, requestEntity } from "./requests";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";

/*
 * ENTITIES domain on sample data: the summary a drawer shows. Outside the caller's reach, or of
 * a kind their role may not see, an entity is `not_found`, the same as one that does not exist.
 */

function academy(caller: Caller, id: string, state: FixtureState): AcademyEntity {
  const { world, official } = caller;
  const a = academyInReach(caller, id);
  const p = privacyFor(world.profile);
  const standing = ACADEMY_STANDING[a.key];
  // Today's visits and the ones still to come, as far as this official may know of them.
  const visits = visibleInspections(caller, official.leaves, state).filter(
    (i) => i.academy === a.key && i.date >= LOCAL_TODAY,
  );
  const next = nextInspectionOf(state, a.key, official.can.planInspections);
  const last = lastInspectionOf(a.key);
  const cases = casesOfAcademy(caller, a.key, state).filter((c) => !c.closed);
  const alerts = TOP_ALERTS.filter(
    (x) => x.academy === a.key && (!x.safeguarding || official.can.viewSafeguardingByAcademy),
  );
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
    pillars: pillarsOf(a),
    staff: standing.staff,
    open: {
      findings: sum(standing.findings),
      cases: openCasesOf(state, a.key).length,
      // Waiting for an approver or the academy, or readable now: for the requests role only.
      requests: official.can.sections.includes("requests")
        ? Object.values(openRequests(state, a.key)).flat().length
        : 0,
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
    lastInspection: last ? { id: last.id, date: last.date, findings: last.findings ?? {} } : null,
    nextInspection: next
      ? { id: next.id, date: next.date, time: next.time, kind: next.kind }
      : null,
    related: [
      { kind: "area", id: a.areaId },
      { kind: "office", id: a.officeId },
      ...alerts.map((x) => ({ kind: "alert" as const, id: x.id })),
      ...visits.map((i) => ({ kind: "inspection" as const, id: i.id })),
      ...cases.map((c) => ({ kind: "case" as const, id: caseIdOf(world, c.seed) })),
    ],
    can: {
      openPage: official.can.sections.includes("academies"),
      planInspection: official.can.planInspections && a.licence.status !== "applicant",
      requestRecords: official.can.requestRecords && a.licence.status !== "applicant",
    },
  };
}

function place(
  caller: Caller,
  kind: "area" | "office",
  id: string,
  state: FixtureState,
): PlaceEntity {
  const { world, official } = caller;
  const office = OFFICES.find((o) => world.officeOf[o].id === id);
  const area = world.profile.areas.find((a) => a.id === id);
  if (kind === "office" ? !office : !area) throw notFound();
  const leaves = world.leavesOf(id);
  if (!leaves?.length || !leaves.every((l) => official.leaves.includes(l))) throw notFound();
  const p = privacyFor(world.profile);
  const f = figuresOf(leaves);
  const visits = inspectionFigures(state, leaves);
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
      inspectionsDue: visits.thisMonth - visits.done,
      openFindings: f.findings.critical + f.findings.major + f.findings.minor,
      openCases: caseFigures(state, leaves).open,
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

function inspection(caller: Caller, id: string, state: FixtureState): InspectionEntity {
  const { world, official } = caller;
  const visit = allInspections(state).find((i) => i.id === id);
  if (!visit) throw notFound();
  const a = world.academy(visit.academy);
  // In reach by the academy or by the branch visited; an unannounced visit still to come is
  // known only to those who plan inspections.
  if (!inReach(caller, a) && !official.leaves.includes(inspectionLeaf(visit))) throw notFound();
  if (hiddenUntilArrival(visit) && !official.can.planInspections) throw notFound();
  const branch = a.branches[visit.branch]!;
  return {
    kind: "inspection",
    id: visit.id,
    number: inspectionNumber(world, visit),
    academy: { id: a.id, name: a.name },
    branch,
    inspectionKind: visit.kind,
    date: visit.date,
    time: visit.time,
    inspector: world.officialRef(visit.inspector),
    status: visit.status,
    findings: visit.findings ?? {},
    checklist: checklistOf(visit),
    noticeToAcademy: visit.noticeToAcademy,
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
            return academy(caller, ref.id, rt.state);
          case "area":
          case "office":
            return place(caller, ref.kind, ref.id, rt.state);
          case "alert":
            return alert(caller, ref.id);
          case "inspection":
            return inspection(caller, ref.id, rt.state);
          case "case":
            return caseEntity(caller, ref.id, rt.state);
          case "request":
            return requestEntity(caller, ref.id, rt.state);
          default:
            throw notFound();
        }
      }),
  };
}
