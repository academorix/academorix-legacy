import type { AcademyPage, RegisterRow, RegisterSummary } from "../../contracts/academies";
import { NAMED_SPORT_KEYS } from "../sports";
import type { AcademyEntity } from "../../contracts/entities";
import type { ReportsThrough, SportKey } from "../../contracts/common";
import { PACK, REQUIREMENTS_TOTAL } from "./academies-data";
import {
  LEAF_OFFICE,
  LEAVES,
  LOCAL_TODAY,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import { privacyFor } from "./privacy";
import { academyInitials } from "./reach";
import { noteActivity, notesOf } from "./academy-notes";
import type { Caller, FixtureState } from "./runtime";
import type { World, WorldAcademy } from "./world";

/*
 * Academies added to the register in the demo ("Add an academy", board CcRegister). Each is an
 * applicant: licence pending under an application number, no score, no athletes, no branch on the
 * map yet. They are kept in `FixtureState.addedAcademies`, join the register's list and head and
 * have a page and a drawer of their own, and "Reset demo data" clears them. They are not in the
 * sample world, so the figures of the overview, the map and the national view stay the sample
 * world's (the register's head is the one place they are added). Nothing here is a real academy.
 */

/** An academy added in the demo, as it is kept in storage. */
export interface StoredAddedAcademy {
  /** The application's serial in the year (`2026-0208`); the authority's prefix is added. */
  serial: string;
  /** The name as typed (English; the app shows it in every language). */
  name: string;
  areaId: string;
  sports: readonly SportKey[];
  reportsThrough: ReportsThrough;
  /** The day it was added. */
  on: string;
  by: OfficialKey;
  /** Set when the application was approved (`decideApplication`): the academy is then licensed. */
  approved?: { on: string; licenceNumber: string; validTo: string };
  /** Set when the application was declined: the applicant leaves the register's list. */
  declinedOn?: string;
}

type Stored = Pick<FixtureState, "addedAcademies">;

/** The first application serial the demo gives: the sample world's own go up to 0207. */
export const FIRST_ADDED_SERIAL = 208;

/** The sports an academy can be added with: the registry's own, without `generic`. */
export const ADD_SPORTS: readonly SportKey[] = NAMED_SPORT_KEYS;

export const ADD_ROUTES: readonly ReportsThrough[] = ["academorix", "portal", "import"];
export const ADD_NAME_LENGTH = { min: 3, max: 80 } as const;

export const addedOf = (state: Stored): readonly StoredAddedAcademy[] => state.addedAcademies ?? [];

/** The academies added that are still on the register: a declined application leaves it. */
export const addedLive = (state: Stored): readonly StoredAddedAcademy[] =>
  addedOf(state).filter((a) => !a.declinedOn);

export const addedIdOf = (a: StoredAddedAcademy) => `aca_new_${a.serial.replace("-", "_")}`;

export const addedNumberOf = (world: World, a: StoredAddedAcademy) =>
  `${world.def.applicationPrefix}-${a.serial}`;

/** The serial the next academy added takes. */
export const nextAddedSerial = (state: Stored) =>
  `2026-${String(FIRST_ADDED_SERIAL + addedOf(state).length).padStart(4, "0")}`;

/** The smallest area an academy is added in, or `undefined` for an id that is not one. */
export const leafOfArea = (world: World, areaId: string): LeafSlot | undefined =>
  LEAVES.find((l) => world.areaOf[l].id === areaId);

/** Whether a sample academy is one added in the demo (it has no place in the sample tables). */
export const isAdded = (a: { id: string }) => a.id.startsWith("aca_new_");

/** The academies added in the demo inside these areas, as the register's list handles them. */
export function addedIn(world: World, state: Stored, leaves: readonly LeafSlot[]): WorldAcademy[] {
  return addedLive(state)
    .filter((a) => {
      const leaf = leafOfArea(world, a.areaId);
      return leaf !== undefined && leaves.includes(leaf);
    })
    .map((a) => worldAcademy(world, a));
}

/** An added academy shaped as a sample academy, for the list's filters and order. */
export function worldAcademy(world: World, a: StoredAddedAcademy): WorldAcademy {
  const leaf = leafOfArea(world, a.areaId)!;
  return {
    // Not a key of the sample tables: every read of those goes through `isAdded` first.
    key: addedIdOf(a) as AcademyKey,
    id: addedIdOf(a),
    name: { en: a.name },
    leaf,
    areaId: a.areaId,
    officeId: world.officeOf[LEAF_OFFICE[leaf]].id,
    sports: a.sports,
    athletes: null,
    branches: [],
    reportsThrough: a.reportsThrough,
    licence: a.approved
      ? {
          number: a.approved.licenceNumber,
          status: "licensed",
          date: a.approved.on,
          validTo: a.approved.validTo,
        }
      : { number: addedNumberOf(world, a), status: "applicant", date: a.on },
    // An approved academy has no score yet: it reads as provisional, like any new one.
    band: a.approved ? "provisional" : "none",
    score: null,
  };
}

/**
 * The smallest areas of the academies approved in the demo, one entry each: the fixture's
 * figures (overview, map, national) count them like any other academy while a call runs
 * (`withApprovedFigures`).
 */
export function approvedLeaves(state: Stored, world: World): LeafSlot[] {
  return addedLive(state)
    .filter((a) => a.approved)
    .map((a) => leafOfArea(world, a.areaId))
    .filter((l): l is LeafSlot => l !== undefined);
}

/** The added academy with this id inside the caller's reach, or `null`. */
export function addedById(caller: Caller, state: Stored, id: string): WorldAcademy | null {
  if (!isAdded({ id })) return null;
  const found = addedIn(caller.world, state, caller.official.leaves).find((a) => a.id === id);
  return found ?? null;
}

export function addedRegisterRow(caller: Caller, a: WorldAcademy): RegisterRow {
  return {
    academy: { id: a.id, name: a.name },
    initials: academyInitials(a.name.en),
    areaId: a.areaId,
    officeId: a.officeId,
    place: a.place,
    sports: a.sports,
    athletes: null,
    licence: a.licence,
    band: a.band,
    score: null,
    gateFailed: false,
    lastInspection: null,
    openFindings: 0,
    openFindingsBySeverity: {},
    correctiveOverdue: 0,
    reportsThrough: a.reportsThrough,
    selfDeclared: false,
    // An applicant has no case, so nothing waits on it.
    approvalPending: false,
    canOpen: true,
    canPlanInspection: caller.official.can.planInspections && a.licence.status !== "applicant",
  };
}

/** The register's head with the academies added in the demo counted in. */
export function withAdded(
  summary: RegisterSummary,
  added: readonly WorldAcademy[],
): RegisterSummary {
  // An approved academy is counted with the others by the fixture's figures (`approvedLeaves`),
  // so only the applicants are added here.
  const open = added.filter((a) => a.licence.status === "applicant");
  if (!open.length) return summary;
  const through = { ...summary.reportsThrough };
  for (const a of open) through[a.reportsThrough] += 1;
  return {
    ...summary,
    total: summary.total + open.length,
    applicants: summary.applicants + open.length,
    reportsThrough: through,
    figures: summary.figures.map((f) =>
      f.key === "all" || f.key === "applicants" ? { ...f, count: f.count + open.length } : f,
    ),
  };
}

export function addedPage(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyPage {
  const { world, official } = caller;
  return {
    academy: { id: a.id, name: a.name },
    initials: academyInitials(a.name.en),
    workedOutAt: world.workedOutAt,
    areaId: a.areaId,
    officeId: a.officeId,
    areaIds: [a.areaId],
    sports: a.sports,
    athletes: null,
    reportsThrough: a.reportsThrough,
    selfDeclared: false,
    band: a.band,
    score: null,
    gateFailed: false,
    scoreHistory: [],
    pillars: null,
    licence: {
      ...a.licence,
      conditions: [],
      issuedBy: null,
      history: [],
    },
    requirements: {
      total: REQUIREMENTS_TOTAL,
      approved: 0,
      needsAcademy: 0,
      inReview: 0,
      notYet: REQUIREMENTS_TOTAL,
      packVersion: PACK.version,
      open: [],
    },
    staff: null,
    branches: [],
    lastInspection: null,
    nextInspection: null,
    counts: {
      inspections: 0,
      openFindings: 0,
      cases: official.can.sections.includes("cases") ? 0 : null,
    },
    activity: [
      ...notesOf(state, a.id)
        .map((n) => noteActivity(world, n))
        .reverse(),
      {
        id: `act_${a.id}_1`,
        kind: "application_received",
        at: world.at(`${a.licence.date ?? LOCAL_TODAY}T09:00:00`),
        params: { number: a.licence.number },
      },
    ],
    can: { planInspection: false, requestRecords: false, openCase: false, addNote: true },
    addedHere: true,
  };
}

export function addedEntity(caller: Caller, a: WorldAcademy): AcademyEntity {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  return {
    kind: "academy",
    academy: { id: a.id, name: a.name },
    areaId: a.areaId,
    officeId: a.officeId,
    place: a.place,
    sports: a.sports,
    athletes: null,
    branches: [],
    reportsThrough: a.reportsThrough,
    selfDeclared: false,
    licence: a.licence,
    band: a.band,
    score: null,
    pillars: null,
    staff: null,
    open: { findings: 0, cases: 0, requests: 0, alerts: 0 },
    incidents12Months: p.banded(0, false),
    incidentsByKind: {
      injury: p.banded(0, false),
      illness: p.banded(0, false),
      behaviour: p.banded(0, false),
      nearMiss: p.banded(0, false),
    },
    lastInspection: null,
    nextInspection: null,
    related: [
      { kind: "area", id: a.areaId },
      { kind: "office", id: a.officeId },
    ],
    can: {
      openPage: official.can.sections.includes("academies"),
      planInspection: false,
      requestRecords: false,
    },
  };
}
