import type { OversightSection } from "../contracts/session";
import { visitKindOf } from "../checklist";
import { isApiError } from "../core/errors";
import { versionOn } from "./checklist-packs";
import type {
  AcademyEntity,
  EntitiesApi,
  EntityRef,
  EntityView,
  InspectionEntity,
  PlaceEntity,
} from "../contracts/entities";
import { addedById, addedEntity } from "./academies-added";
import { recordAudit } from "./admin-state";
import { BOUNCING_ACADEMY, deliveryView, latestDeliveries, queueDeliveries } from "./deliveries";
import { pillarsOf } from "./academies";
import { alertEntity } from "./alerts";
import {
  ACADEMY_STANDING,
  LEAF_OFFICE,
  LOCAL_NOW,
  LOCAL_TODAY,
  OFFICES,
  type LeafSlot,
} from "./base";
import { caseEntity, caseIdOf, casesOfAcademy } from "./cases";
import { caseFigures } from "./cases-data";
import { lastInspectionNow, standingNow } from "./field-standing";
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
import { alertSeeds, wholeOffices } from "./overview";
import { privacyFor } from "./privacy";
import { notFound, scoreOn, sumFindings as sum } from "./reach";
import { openRequests, requestEntity } from "./requests";
import { remindRequirement, requirementEntity } from "./requirements";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { WorldAcademy } from "./world";

/*
 * ENTITIES domain on sample data: the summary a drawer shows. Every kind belongs to a section.
 * Outside the caller's reach, or of a kind whose section their role lacks, an entity is
 * `not_found`, the same as one that does not exist (a drawer address can be shared: it must not
 * say that the thing is there). What an answer relates to, and what it counts as open, is only
 * what this caller could open.
 */

/** The section a kind belongs to (any one of them is enough). */
const SECTIONS_OF: Record<EntityRef["kind"], readonly OversightSection[]> = {
  academy: ["academies"],
  area: ["map", "overview"],
  office: ["map", "overview"],
  alert: ["alerts"],
  inspection: ["inspections"],
  case: ["cases"],
  request: ["requests"],
  requirement: ["academies"],
};

/** Whether the caller's role includes one of these sections. Never throws: the caller decides. */
const has = ({ official }: Caller, ...sections: readonly OversightSection[]) =>
  sections.some((s) => official.can.sections.includes(s));

/**
 * The one rule for an academy as an entity: its MAIN area is inside the caller's reach. Reaching
 * only the area of one of its branches is not enough (the branch shows on the map, the academy
 * does not open).
 */
function academyOf(caller: Caller, id: string): WorldAcademy {
  const a = caller.world.academies.find((x) => x.id === id);
  if (!a || !caller.official.leaves.includes(a.leaf)) throw notFound();
  return a;
}

function academy(caller: Caller, id: string, state: FixtureState): AcademyEntity {
  // An academy added to the register in the demo has no place in the sample tables below.
  const added = addedById(caller, state, id);
  if (added) return addedEntity(caller, added);
  const { world, official } = caller;
  const a = academyOf(caller, id);
  const p = privacyFor(world.profile);
  const standing = standingNow(state, a.key);
  // Today's visits and the ones still to come, as far as this official may know of them.
  const visits = visibleInspections(caller, official.leaves, state).filter(
    (i) => i.academy === a.key && i.date >= LOCAL_TODAY,
  );
  const next = nextInspectionOf(state, a.key, official.can.planInspections);
  const last = lastInspectionNow(state, a.key);
  const cases = casesOfAcademy(caller, a.key, state).filter((c) => !c.closed);
  // The same three tests the alert entity makes: the section, reach (the academy's), the role.
  const alerts = has(caller, "alerts")
    ? alertSeeds(state).filter(
        (x) => x.academy === a.key && (!x.safeguarding || official.can.viewSafeguardingByAcademy),
      )
    : [];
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
      // Each count is of what this caller may open: none without the section.
      cases: cases.length,
      // Waiting for an approver or the academy, or readable now: for the requests role only.
      requests: has(caller, "requests")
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
    lastInspection: last
      ? {
          // The visit is a fact of the academy; its drawer is for those who may open it.
          id:
            last.id && opens(caller, { kind: "inspection", id: last.id }, state)
              ? last.id
              : undefined,
          date: last.date,
          findings: last.findings ?? {},
        }
      : null,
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
      openPage: has(caller, "academies"),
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
    academies: {
      items: named.slice(0, 5).map((a) => academyRow(caller, a, state)),
      total: f.academies,
    },
  };
}

function inspection(caller: Caller, id: string, state: FixtureState): InspectionEntity {
  const { world, official } = caller;
  const visit = allInspections(state).find((i) => i.id === id);
  if (!visit) throw notFound();
  const a = world.academy(visit.academy);
  // In reach by the academy's main area or by the branch visited; an unannounced visit still to
  // come is known only to those who plan inspections.
  if (!official.leaves.includes(a.leaf) && !official.leaves.includes(inspectionLeaf(visit)))
    throw notFound();
  if (hiddenUntilArrival(visit) && !official.can.planInspections) throw notFound();
  const branch = a.branches[visit.branch]!;
  return {
    kind: "inspection",
    id: visit.id,
    number: inspectionNumber(world, visit),
    academy: { id: a.id, name: a.name },
    branch,
    inspectionKind: visit.kind,
    visitKind: visit.visitKind ?? visitKindOf(visit.kind),
    packVersion: versionOn(visit.visitKind ?? visitKindOf(visit.kind), visit.date).version,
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

/** One entity as its kind builds it: the section first, then reach, then the kind's own rules. */
function build(caller: Caller, ref: EntityRef, state: FixtureState): EntityView {
  // An unknown kind has no section: `not_found`, like an unknown id.
  const sections = SECTIONS_OF[ref.kind] as readonly OversightSection[] | undefined;
  if (!sections || !has(caller, ...sections)) throw notFound();
  switch (ref.kind) {
    case "academy":
      return academy(caller, ref.id, state);
    case "area":
    case "office":
      return place(caller, ref.kind, ref.id, state);
    case "alert":
      return alertEntity(caller, ref.id, state);
    case "inspection":
      return inspection(caller, ref.id, state);
    case "case":
      return caseEntity(caller, ref.id, state);
    case "request":
      return requestEntity(caller, ref.id, state);
    case "requirement":
      return requirementEntity(caller, ref.id, state);
    default:
      throw notFound();
  }
}

/** Whether this caller would get the entity: the very check `getEntity` makes, nothing looser. */
function opens(caller: Caller, ref: EntityRef, state: FixtureState): boolean {
  try {
    build(caller, ref, state);
    return true;
  } catch (e) {
    if (isApiError(e, "not_found")) return false;
    throw e;
  }
}

export function entitiesFixture(rt: FixtureRuntime): EntitiesApi {
  return {
    getEntity: (ref: EntityRef) =>
      rt.read("getEntity", (): EntityView => {
        // A drawer opens from any screen, so the kind decides the section, not the screen.
        const caller = rt.caller();
        let entity = build(caller, ref, rt.state);
        // What became of the reminder's message (the latest one sent for this requirement).
        if (entity.kind === "requirement" && entity.reminded)
          entity = {
            ...entity,
            reminded: {
              ...entity.reminded,
              deliveries: latestDeliveries(rt, "requirement_reminder", ref.id),
            },
          };
        if (!("related" in entity)) return entity;
        // Whatever a kind relates to, the answer lists only what this caller can open.
        return { ...entity, related: entity.related.filter((r) => opens(caller, r, rt.state)) };
      }),

    remindRequirement: ({ requirementId, idempotencyKey }) =>
      rt.write("remindRequirement", idempotencyKey, () => {
        const caller = rt.caller("academies");
        const reminded = remindRequirement(caller, requirementId, rt.state);
        // The message to the academy's contact: one academy's address is stale and bounces.
        const academyId = requirementId.split("~")[0]!;
        const academy = caller.world.academies.find((a) => a.id === academyId);
        const queued = queueDeliveries(rt, caller, "requirement_reminder", requirementId, [
          {
            to: { kind: "academy", id: academyId },
            plan: academy?.key === BOUNCING_ACADEMY ? "bounce" : "ok",
          },
        ]);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "system",
          what: { key: "sent_requirement_reminder" },
          academy: "all",
        });
        return { ...reminded, deliveries: queued.map((d) => deliveryView(rt, d)) };
      }),
  };
}
