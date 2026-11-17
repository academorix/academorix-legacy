import type {
  AcademiesApi,
  AcademiesQuery,
  AddAcademyInput,
  AcademyActivity,
  AcademyBranch,
  AddAcademyNoteInput,
  AcademyLicence,
  AcademyPage,
  AcademyStaffMember,
  AcademyStaffView,
  CredentialKey,
  LicenceRenewal,
  RegisterFigure,
  RegisterRow,
  RegisterSortKey,
  RegisterSummary,
  ScorecardPillar,
  ScorecardStandard,
  ScorecardView,
  StandardKey,
  StandardValue,
} from "../contracts/academies";
import type { Band, LicenceStatus, Rate, TextRef } from "../contracts/common";
import type { PillarScore } from "../contracts/entities";
import { ApiError } from "../core/errors";
import { decodeCursor, encodeCursor } from "./paging";
import {
  blocks,
  BRANCHES,
  CONCERNS_12_MONTHS,
  GATE_FOUND_ON,
  HISTORY_MONTHS,
  LICENCE_CONDITIONS,
  LICENCE_FIRST,
  LINKED_ON,
  MOVED_PILLAR,
  PACK,
  REGISTER_CHECKED_ON,
  RENEWAL_NOTES,
  REQUIREMENTS,
  REQUIREMENTS_TOTAL,
  requirementId,
  SCORE_HISTORY,
  SELF_DECLARED,
  staffOf,
  standardOf,
  standardPoints,
  STANDARDS,
  SURVEY,
  type PackStandard,
  type StaffSeed,
} from "./academies-data";
import {
  ADD_NAME_LENGTH,
  ADD_ROUTES,
  ADD_SPORTS,
  addedById,
  addedIn,
  addedLive,
  addedPage,
  addedRegisterRow,
  isAdded,
  leafOfArea,
  nextAddedSerial,
  withAdded,
} from "./academies-added";
import { academiesWithPendingCase } from "./approvals";
import { registerApplicant } from "./applications";
import {
  refuseAPerson,
  NOTE_LENGTH,
  nextNoteInstant,
  noteActivity,
  notesOf,
  type StoredAcademyNote,
} from "./academy-notes";
import { recordAudit } from "./admin-state";
import { requirementsWithEvidence } from "./evidence-data";
import {
  ACADEMY_STANDING,
  LEAF_OFFICE,
  LEAVES,
  LOCAL_NOW,
  LOCAL_TODAY,
  PILLAR_POINTS,
  PILLARS,
  type AcademyKey,
  type LeafSlot,
} from "./base";
import { caseIdOf, casesOfAcademy } from "./cases";
import { appealPending } from "./appeals-data";
import { licenceAfterAppeal, openCasesOf } from "./cases-data";
import { lastInspectionNow, standingNow } from "./field-standing";
import { figuresOf, LEAF_CLUSTERS } from "./figures";
import { inspectionNumber, inspectionRow, visibleInspections } from "./inspections";
import {
  allInspections,
  checklistOf,
  inspectionLeaf,
  lastInspectionOf,
  nextInspectionOf,
} from "./inspections-data";
import { BAND_ORDER, filtered, licenceMatches, namedIn, onMap } from "./map";
import { privacyFor } from "./privacy";
import {
  academyInitials,
  academyInReach,
  addDays,
  bandOfScore,
  gateFailed,
  initialsOf,
  scoreOn,
  sumFindings,
} from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World, WorldAcademy } from "./world";

/*
 * ACADEMIES domain on sample data: the register, one academy's page, its scorecard and the staff
 * it named for the coach register. Everything is cut to the caller's reach first; an academy
 * outside it is `not_found`. No answer names a child: athletes are counts, staff are adults.
 */

type PillarKey = PillarScore["key"];

// ---------------------------------------------------------------------------------------------
// The register
// ---------------------------------------------------------------------------------------------

/**
 * How many academies of one smallest area a filter keeps. The sample world names twelve
 * academies; the others exist as figures, so a filter is answered from the area's figures. Two
 * filters together are an estimate (each one's share of the area, multiplied).
 */
const countIn = (leaf: LeafSlot, q: AcademiesQuery): number => filtered(q)[leaf].academies;

const REGISTER_SORTS: readonly RegisterSortKey[] = [
  "band",
  "name",
  "licenceExpiry",
  "lastInspection",
];

/** A branch of the academy sits inside the box (west, south, east, north): the map's "In view". */
function placedIn(a: WorldAcademy, box: readonly number[]): boolean {
  return (
    onMap(a) &&
    a.branches.some(
      (b) => b.at[0] >= box[0]! && b.at[0] <= box[2]! && b.at[1] >= box[1]! && b.at[1] <= box[3]!,
    )
  );
}

function registerRow(caller: Caller, a: WorldAcademy, approvalPending = false): RegisterRow {
  // An academy added in the demo has no place in the sample tables below.
  if (isAdded(a)) return addedRegisterRow(caller, a);
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const standing = ACADEMY_STANDING[a.key];
  const last = lastInspectionOf(a.key);
  return {
    academy: { id: a.id, name: a.name },
    initials: academyInitials(a.name.en),
    areaId: a.areaId,
    officeId: a.officeId,
    place: a.place,
    sports: a.sports,
    athletes: a.athletes === null ? null : p.count(a.athletes),
    licence: a.licence,
    band: a.band,
    score: a.score,
    gateFailed: gateFailed(a),
    lastInspection: last ? { date: last.date, findings: last.findings ?? {} } : null,
    openFindings: sumFindings(standing.findings),
    openFindingsBySeverity: standing.findings,
    correctiveOverdue: standing.correctiveOverdue ?? 0,
    reportsThrough: a.reportsThrough,
    selfDeclared: Boolean(a.selfDeclared),
    selfDeclaredItems: SELF_DECLARED[a.key]?.items,
    figuresFrom: a.figuresFrom,
    approvalPending,
    canOpen: true,
    canPlanInspection: official.can.planInspections && a.licence.status !== "applicant",
  };
}

function registerSummary(
  world: World,
  leaves: readonly LeafSlot[],
  canAdd: boolean,
): RegisterSummary {
  const f = figuresOf(leaves);
  const through = (route: "academorix" | "portal" | "import") => {
    const part = filtered({ reportsThrough: route });
    return leaves.reduce((n, l) => n + part[l].academies, 0);
  };
  const figures: RegisterFigure[] = [
    { key: "all", count: f.academies, filter: {} },
    {
      key: "licensed",
      count: f.licensed,
      detail: f.withConditions,
      filter: { licenceStatus: "any_licensed" },
    },
    { key: "expiring", count: f.expiringIn30Days, filter: { licenceStatus: "expiring" } },
    { key: "below", count: f.bands.below, detail: f.belowByGate, filter: { band: "below" } },
    {
      key: "paused_or_suspended",
      count: f.pausedOrSuspended,
      filter: { licenceStatus: "paused_or_suspended" },
    },
    { key: "lapsed", count: f.lapsed, filter: { licenceStatus: "lapsed" } },
    { key: "applicants", count: f.applicants, filter: { licenceStatus: "applicant" } },
  ];
  return {
    workedOutAt: world.workedOutAt,
    total: f.academies,
    licensed: f.licensed,
    withConditions: f.withConditions,
    expiringIn30Days: f.expiringIn30Days,
    belowStandard: f.bands.below,
    belowByGate: f.belowByGate,
    pausedOrSuspended: f.pausedOrSuspended,
    lapsed: f.lapsed,
    applicants: f.applicants,
    reportsThrough: {
      academorix: through("academorix"),
      portal: through("portal"),
      import: through("import"),
    },
    figures,
    canAdd,
  };
}

// ---------------------------------------------------------------------------------------------
// One academy
// ---------------------------------------------------------------------------------------------

const addYears = (date: string, years: number) =>
  `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;

function licenceOf(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyLicence {
  const { world } = caller;
  const first = LICENCE_FIRST[a.key];
  const history: LicenceRenewal[] = [];
  if (first) {
    for (let on = first.on; on <= LOCAL_TODAY; on = addYears(on, 1)) {
      const note = RENEWAL_NOTES[a.key]?.[on.slice(0, 4)];
      history.unshift({
        kind: on === first.on ? "first_issue" : "renewal",
        on,
        validTo: addDays(addYears(on, 1), -1),
        by: on === first.on ? null : world.officialRef("licensing"),
        applicationNumber:
          on === first.on ? `${world.def.applicationPrefix}-${first.application}` : undefined,
        note: note ? { key: note.key, params: note.params } : undefined,
        branchId: note?.branch === undefined ? undefined : a.branches[note.branch]?.id,
      });
    }
  }
  const withMeasure = casesOfAcademy(caller, a.key, state).find((c) => !c.closed && c.measure);
  const after = licenceAfterAppeal(state, a.key);
  const licence = { ...a.licence, ...(after?.status ? { status: after.status } : {}) };
  if (after?.date) licence.date = after.date;
  const paused = licence.status === "paused" || licence.status === "suspended";
  return {
    ...licence,
    validFrom: history[0]?.on,
    validTo: a.licence.validTo ?? (paused ? history[0]?.validTo : undefined),
    conditions: LICENCE_CONDITIONS[a.key] ?? [],
    measure: paused
      ? {
          kind: licence.status === "paused" ? "pause_new_members" : "suspension",
          until: licence.date ?? LOCAL_TODAY,
          appealInProgress: openCasesOf(state, a.key).some((c) => appealPending(c.appeal)),
          caseId: withMeasure ? caseIdOf(world, withMeasure.seed) : undefined,
        }
      : undefined,
    issuedBy: first ? { officeId: a.officeId, official: world.officialRef("licensing") } : null,
    firstIssued: first?.on,
    history,
    registryCheckedOn: first
      ? (state.registryChecks?.[a.key]?.on ?? REGISTER_CHECKED_ON)
      : undefined,
    nextRenewalOpens: a.licence.validTo ? addDays(a.licence.validTo, -90) : undefined,
  };
}

export function branchesOf(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyBranch[] {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const seeds = BRANCHES[a.key];
  const numbers = a.branches.map((_, n) => seeds?.[n]?.athletes);
  const counts =
    a.athletes === null
      ? null
      : numbers.every((n) => n !== undefined)
        ? p.line(numbers as number[])
        : a.branches.length === 1
          ? [p.count(a.athletes)]
          : null;
  const visits = visibleInspections(caller, LEAVES, state).filter((i) => i.academy === a.key);
  return a.branches.map((b, n) => {
    const here = visits.filter((i) => i.branch === n);
    const done = here.filter((i) => i.status === "done");
    const last = done[done.length - 1];
    const next = here.find((i) => i.status !== "done" && i.date >= LOCAL_TODAY);
    const seed = seeds?.[n];
    return {
      id: b.id,
      name: b.name,
      areaId: b.areaId,
      officeId: world.officeOf[LEAF_OFFICE[inspectionLeaf({ academy: a.key, branch: n })]].id,
      at: b.at,
      sports: seed?.sports ? seed.sports.map((i) => a.sports[i]!) : a.sports,
      athletes: counts?.[n] ?? null,
      premises: seed?.premises ?? {
        status: "approved",
        validTo: a.licence.validTo ?? "2027-06-30",
      },
      lastInspection: last ? { id: last.id, date: last.date, findings: last.findings ?? {} } : null,
      nextInspection:
        next && (official.can.planInspections || next.noticeToAcademy || next.date === LOCAL_TODAY)
          ? { id: next.id, date: next.date, time: next.time, kind: next.kind }
          : null,
    };
  });
}

/** The staff an academy named, with the authority's names for them. */
export function staffMembers(world: World, a: WorldAcademy): AcademyStaffMember[] {
  const names = world.def.staff[a.key];
  return staffOf(a.key)
    .slice(0, names.length)
    .map((s: StaffSeed, n) => ({
      id: `stf_${a.key}_${n + 1}`,
      name: names[n]!,
      initials: initialsOf(names[n]!.en),
      picture: world.pictureOf(names[n]!),
      roleKey: s.role,
      branchId: a.branches[s.branch]?.id,
      joinedOn: s.joinedOn,
      fullyVerified:
        !Object.values(s.credentials).some((c) => blocks(c.status)) &&
        s.register.status !== "not_registered",
      credentials: s.credentials,
      coachRegister:
        s.register.status === "registered"
          ? { status: "registered", checkedOn: REGISTER_CHECKED_ON }
          : s.register,
    }));
}

const CREDENTIALS: readonly CredentialKey[] = [
  "background_check",
  "coaching_licence",
  "first_aid",
  "safeguarding_training",
];

export function staffSummary(a: WorldAcademy, members: readonly AcademyStaffMember[]) {
  const standing = ACADEMY_STANDING[a.key].staff;
  const total = standing?.total ?? 0;
  const fullyVerified = standing?.fullyVerified ?? 0;
  return {
    total,
    fullyVerified,
    expiring: members.filter((m) =>
      Object.values(m.credentials).some((c) => c.status === "expiring"),
    ).length,
    notVerified: total - fullyVerified,
  };
}

function activityOf(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyActivity[] {
  const { world } = caller;
  const out: (Omit<AcademyActivity, "id" | "at"> & { at: string; id?: string })[] = [];
  if (a.licence.status === "applicant")
    out.push({
      kind: "application_received",
      at: `${a.licence.date}T09:00:00`,
      params: { number: a.licence.number },
    });
  else if (a.figuresFrom)
    out.push({
      kind: "report_late",
      at: "2026-11-05T02:00:00",
      params: { from: a.figuresFrom, days: 9 },
    });
  else
    out.push({
      kind: "figures_received",
      at: `${LOCAL_TODAY}T02:00:00`,
      params: {
        through: a.reportsThrough,
        figures: 31,
        hidden: a.athletes && a.athletes < 60 ? 9 : 3,
      },
    });
  const visits = visibleInspections(caller, LEAVES, state).filter((i) => i.academy === a.key);
  for (const i of visits) {
    const number = inspectionNumber(world, i);
    if (i.status === "planned")
      out.push({
        kind: "inspection_planned",
        at: i.plannedAt ?? `${addDays(i.date, -7)}T11:00:00`,
        params: { date: i.date, time: i.time, number },
        by: world.officialRef(i.plannedBy ?? i.inspector),
        opens: { kind: "inspection", id: i.id },
      });
    else if (i.status === "done" && i.date >= addDays(LOCAL_TODAY, -45))
      out.push({
        kind: "inspection_done",
        at: `${i.date}T${i.time}:00`,
        params: { date: i.date, number, findings: sumFindings(i.findings ?? {}) },
        by: world.officialRef(i.inspector),
        opens: { kind: "inspection", id: i.id },
      });
  }
  for (const m of staffOf(a.key))
    for (const c of CREDENTIALS) {
      const cred = m.credentials[c];
      if (cred.status === "expired" && cred.date)
        out.push({
          kind: "credential_expired",
          at: `${cred.date}T02:00:00`,
          params: { credential: c, count: 1 },
        });
      if (cred.status === "in_review" && cred.sentOn)
        out.push({
          kind: "evidence_sent",
          at: `${cred.sentOn}T09:00:00`,
          params: { credential: c, count: 1 },
        });
    }
  for (const c of casesOfAcademy(caller, a.key, state)) {
    const lastSeed = c.seed.entries[c.seed.entries.length - 1]!;
    const lastIssued = c.issued[c.issued.length - 1];
    out.push({
      kind: "case_step",
      at: lastIssued?.at ?? lastSeed.at,
      params: {
        caseId: caseIdOf(world, c.seed),
        step: lastIssued
          ? lastIssued.kind === "close"
            ? "closed"
            : lastIssued.kind
          : lastSeed.kind,
      },
      opens: { kind: "case", id: caseIdOf(world, c.seed) },
    });
  }
  const first = LICENCE_FIRST[a.key];
  if (first)
    for (let on = first.on; on <= LOCAL_TODAY; on = addYears(on, 1))
      if (on !== first.on && on >= addDays(LOCAL_TODAY, -200))
        out.push({
          kind: "licence_renewed",
          at: `${on}T09:00:00`,
          params: { validTo: addDays(addYears(on, 1), -1) },
          by: world.officialRef("licensing"),
        });
  if (LINKED_ON[a.key])
    out.push({ kind: "linked", at: `${LINKED_ON[a.key]}T10:00:00`, params: {} });
  // What officials noted on the academy in the demo is part of its activity.
  for (const n of notesOf(state, a.id))
    out.push({
      id: n.id,
      kind: "official_note",
      at: n.at,
      params: {},
      by: world.officialRef(n.by),
      note: n.text,
    });
  return out
    .filter((e) => e.at <= `${LOCAL_TODAY}T23:59:59`)
    .sort((x, y) => y.at.localeCompare(x.at))
    .slice(0, 8)
    .map((e, n) => ({ ...e, id: e.id ?? `act_${a.key}_${n + 1}`, at: world.at(e.at) }));
}

function historyOf(a: WorldAcademy) {
  return (SCORE_HISTORY[a.key] ?? []).map((score, i) => ({
    month: HISTORY_MONTHS[i]!,
    score,
    ...(HISTORY_MONTHS[i] === PACK.inForceFrom ? { packChange: PACK.version } : {}),
  }));
}

/** An academy's pillar points: the drawer and the scorecard read the same ones. */
export function pillarsOf(a: WorldAcademy): PillarScore[] | null {
  const points = PILLAR_POINTS[a.key];
  return points
    ? PILLARS.map((pillar, i) => ({
        key: pillar.key,
        points: points.points[i]!,
        weight: pillar.weight,
        gateFailed: points.gate === pillar.key,
      }))
    : null;
}

function page(caller: Caller, a: WorldAcademy, state: FixtureState): AcademyPage {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const standing = standingNow(state, a.key);
  // Evidence decided in the demo moves the requirement it answers.
  const req = requirementsWithEvidence(state, a.key, REQUIREMENTS[a.key]);
  const members = staffMembers(world, a);
  const last = lastInspectionNow(state, a.key);
  const next = nextInspectionOf(state, a.key, official.can.planInspections);
  const visits = visibleInspections(caller, LEAVES, state).filter((i) => i.academy === a.key);
  const seesCases = official.can.sections.includes("cases");
  const scored = a.licence.status !== "applicant";
  return {
    academy: { id: a.id, name: a.name },
    initials: academyInitials(a.name.en),
    workedOutAt: world.workedOutAt,
    areaId: a.areaId,
    officeId: a.officeId,
    areaIds: [...new Set([a.areaId, ...a.branches.map((b) => b.areaId)])],
    place: a.place,
    sports: a.sports,
    athletes: a.athletes === null ? null : p.count(a.athletes),
    reportsThrough: a.reportsThrough,
    selfDeclared: Boolean(a.selfDeclared),
    selfDeclaredItems: SELF_DECLARED[a.key]?.items,
    figuresFrom: a.figuresFrom,
    band: a.band,
    score: a.score,
    gateFailed: gateFailed(a),
    provisional:
      a.band === "provisional" && a.daysOfData !== undefined
        ? { daysOfData: a.daysOfData, scoreOn: scoreOn(world.now, a.daysOfData) }
        : undefined,
    scoreHistory: historyOf(a),
    pillars: pillarsOf(a),
    licence: licenceOf(caller, a, state),
    requirements: {
      total: REQUIREMENTS_TOTAL,
      approved: req.approved,
      needsAcademy: req.needsAcademy,
      inReview: req.inReview,
      notYet: REQUIREMENTS_TOTAL - req.approved - req.needsAcademy - req.inReview,
      packVersion: PACK.version,
      open: [...req.open]
        .sort((x, y) => Number(y.status === "needs_academy") - Number(x.status === "needs_academy"))
        .map((o) => ({
          id: requirementId(
            a.id,
            o.standard,
            o.branch === undefined ? undefined : a.branches[o.branch]?.id,
          ),
          standardKey: o.standard,
          pillar: standardOf(o.standard).pillar,
          status: o.status,
          source: standardOf(o.standard).source,
          detail: o.detail,
          branchId: o.branch === undefined ? undefined : a.branches[o.branch]?.id,
        })),
    },
    staff: standing.staff
      ? {
          ...staffSummary(a, members),
          attention: members
            .flatMap((m) =>
              CREDENTIALS.filter(
                (c) => blocks(m.credentials[c].status) || m.credentials[c].status === "expiring",
              ).map((c) => ({
                staffId: m.id,
                name: m.name,
                initials: m.initials,
                picture: m.picture,
                roleKey: m.roleKey,
                branchId: m.branchId,
                credential: c,
                status: m.credentials[c].status,
                date: m.credentials[c].date ?? m.credentials[c].sentOn,
                maskedReference: m.credentials[c].maskedReference,
              })),
            )
            // What keeps someone off sessions comes first.
            .sort((x, y) => Number(blocks(y.status)) - Number(blocks(x.status)))
            .slice(0, 4),
        }
      : null,
    branches: branchesOf(caller, a, state),
    lastInspection: last
      ? {
          id: last.id,
          date: last.date,
          kind: last.kind,
          branchId: a.branches[last.branch]!.id,
          findings: last.findings ?? {},
        }
      : null,
    nextInspection: next
      ? {
          id: next.id,
          date: next.date,
          time: next.time,
          kind: next.kind,
          branchId: a.branches[next.branch]!.id,
          inspector: world.officialRef(next.inspector),
          checklist: checklistOf(next),
        }
      : null,
    counts: {
      inspections: visits.length,
      openFindings: sumFindings(standing.findings),
      cases: seesCases
        ? casesOfAcademy(caller, a.key, state).filter((c) => !c.closed).length
        : null,
    },
    activity: activityOf(caller, a, state),
    can: {
      planInspection: official.can.planInspections && scored,
      requestRecords: official.can.requestRecords && scored,
      openCase: official.can.issueCaseSteps && scored,
      addNote: true,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Scorecard
// ---------------------------------------------------------------------------------------------

/** Values the boards give for a standard ("13 of 14"), with the line under them. */
const BOARD_VALUES: Partial<
  Record<AcademyKey, Partial<Record<StandardKey, { met: number; of: number; detail?: TextRef }>>>
> = {
  elite: {
    "people.background_check": { met: 14, of: 14 },
    "people.coaching_licence": {
      met: 9,
      of: 10,
      detail: { key: "expired_on", params: { count: 1, date: "2026-10-31" } },
    },
    "people.first_aid": {
      met: 13,
      of: 14,
      detail: { key: "expired_on", params: { count: 1, date: "2026-11-09" } },
    },
    "people.coach_register": {
      met: 9,
      of: 10,
      detail: { key: "in_grace_to", params: { count: 1, date: "2026-12-03" } },
    },
    "people.head_coach_level": { met: 11, of: 11 },
    "safeguarding.training_coverage": { met: 13, of: 14 },
  },
  karate: {
    "people.background_check": {
      met: 4,
      of: 5,
      detail: { key: "worked_without", params: { count: 1, sessions: 3 } },
    },
    "people.coaching_licence": { met: 4, of: 5 },
    "people.first_aid": { met: 4, of: 5 },
    "people.coach_register": { met: 4, of: 5 },
    "people.head_coach_level": { met: 3, of: 3 },
  },
};

const DOCUMENT_CHECKED_ON = "2026-09-02";
const SURVEY_CLOSED_ON = "2026-10-31";

function standardValue(
  caller: Caller,
  a: WorldAcademy,
  std: PackStandard,
  points: number,
): Pick<ScorecardStandard, "value" | "detail" | "safety"> {
  const { world, official } = caller;
  const p = privacyFor(world.profile);
  const share = points / std.weight;
  const staff = ACADEMY_STANDING[a.key].staff?.total ?? 0;
  const board = BOARD_VALUES[a.key]?.[std.key];
  /** A whole number of things short of all of them, for a standard that lost points. */
  const of = (
    all: number,
    unit: Extract<StandardValue, { kind: "of" }>["unit"],
  ): StandardValue => ({
    kind: "of",
    met: board?.met ?? all - (share === 1 ? 0 : Math.max(1, Math.round(all * (1 - share) * 0.4))),
    of: board?.of ?? all,
    unit,
  });
  /** A rate about sessions or incidents: shown only on a large enough base. */
  const rate = (pct: number, base: number): Rate =>
    base >= world.profile.rateBase ? { kind: "value", pct, base } : { kind: "tooFew" };
  switch (std.shape) {
    case "staff":
      return { value: of(staff, "staff"), detail: board?.detail };
    case "coaches":
      return {
        value: of(Math.max(1, staff - (staff > 3 ? 1 : 0)), "coaches"),
        detail: board?.detail,
      };
    case "teams":
      return { value: of(Math.max(2, Math.round((a.athletes ?? 0) / 20)), "teams") };
    case "branches": {
      const approved = a.branches.filter(
        (_, n) => (BRANCHES[a.key]?.[n]?.premises.status ?? "approved") === "approved",
      ).length;
      return { value: { kind: "of", met: approved, of: a.branches.length, unit: "branches" } };
    }
    case "reports":
      return { value: { kind: "of", met: Math.round(4 * share), of: 4, unit: "reports" } };
    case "answers": {
      const survey = SURVEY[a.key];
      return survey
        ? { value: { kind: "of", met: survey.answers, of: survey.families, unit: "answers" } }
        : { value: { kind: "status", status: "not_met" } };
    }
    case "per100":
      return { value: { kind: "per100", value: Math.round(((1 - share) * 6 + 0.4) * 10) / 10 } };
    case "rate": {
      if (std.key === "safeguarding.triage_on_time")
        return {
          // One academy's concerns are few: never a rate, and a band for everyone but the lead.
          value: { kind: "rate", rate: { kind: "tooFew" } },
          safety: p.banded(CONCERNS_12_MONTHS[a.key] ?? 0, official.can.viewSafeguardingByAcademy),
        };
      const base =
        std.key === "health_safety.incidents_signed_off"
          ? ACADEMY_STANDING[a.key].incidents12Months
          : Math.round((a.athletes ?? 0) * 1.4);
      return { value: { kind: "rate", rate: rate(Math.round((88 + 12 * share) * 10) / 10, base) } };
    }
    default: {
      const inReview = REQUIREMENTS[a.key].open.some(
        (o) => o.standard === std.key && o.status === "in_review",
      );
      const declared =
        Boolean(a.selfDeclared) && (std.source === "document" || std.source === "declaration");
      return {
        value: {
          kind: "status",
          status:
            share === 1
              ? "met"
              : inReview
                ? "in_review"
                : declared
                  ? "self_declared"
                  : share === 0
                    ? "not_met"
                    : "partly",
        },
      };
    }
  }
}

export function scorecardPillars(caller: Caller, a: WorldAcademy): ScorecardPillar[] | null {
  const { world, official } = caller;
  const pillars = pillarsOf(a);
  if (!pillars) return null;
  const lastVisit = lastInspectionOf(a.key)?.date ?? LOCAL_TODAY;
  const verifiedOn = (std: PackStandard) =>
    std.source === "system"
      ? LOCAL_TODAY
      : std.source === "registry"
        ? REGISTER_CHECKED_ON
        : std.source === "inspection"
          ? lastVisit
          : std.source === "survey"
            ? SURVEY_CLOSED_ON
            : DOCUMENT_CHECKED_ON;
  const out = pillars.map((pillar): ScorecardPillar => {
    const points = standardPoints(a.key, pillar.key)!;
    const standards = STANDARDS.filter((s) => s.pillar === pillar.key).map(
      (std, n): ScorecardStandard => {
        const earned = points[n]!;
        const failed = pillar.gateFailed && std.gate && earned === 0;
        const told = standardValue(caller, a, std, earned);
        const short = told.value.kind === "of" ? told.value.of - told.value.met : undefined;
        return {
          key: std.key,
          titleKey: std.key,
          ...told,
          source: failed ? "inspection" : std.source,
          verifiedOn: failed ? (GATE_FOUND_ON[a.key] ?? lastVisit) : verifiedOn(std),
          selfDeclared:
            Boolean(a.selfDeclared) &&
            earned < std.weight &&
            (std.source === "document" || std.source === "declaration"),
          gate: std.gate,
          gateFailed: failed,
          points: earned,
          weight: std.weight,
          whatWouldRaise:
            earned < std.weight
              ? {
                  textKey: std.key,
                  points: std.weight - earned,
                  params: short ? { count: short } : undefined,
                }
              : undefined,
        };
      },
    );
    const safeguarding = pillar.key === "safeguarding";
    return {
      ...pillar,
      standards,
      why: {
        lost: pillar.weight - pillar.points,
        reasons: standards
          .filter((s) => s.points < s.weight)
          .map((s) => ({ standardKey: s.key, lost: s.weight - s.points })),
        note: safeguarding ? { key: "safeguarding_counts_only" } : undefined,
        askOfficial:
          safeguarding && !official.can.viewSafeguardingByAcademy
            ? world.officialRef("safeguarding")
            : undefined,
        academySeesTheSame: true,
      },
    };
  });
  // The pillar with a failed gate is shown first.
  return out.sort((x, y) => Number(y.gateFailed) - Number(x.gateFailed));
}

function scorecard(caller: Caller, a: WorldAcademy, state: FixtureState): ScorecardView {
  const { world } = caller;
  const pillars = scorecardPillars(caller, a);
  const history = historyOf(a);
  const failedPillar = pillars?.find((p) => p.gateFailed);
  const failed = failedPillar?.standards.find((s) => s.gateFailed);
  const inCase = failed
    ? casesOfAcademy(caller, a.key, state).find((c) => !c.closed && c.seed.standard === failed.key)
    : undefined;
  const provisional = a.band === "provisional" && a.daysOfData !== undefined;
  const inspected = lastInspectionOf(a.key) !== null;
  const collecting = (key: PillarKey, note: TextRef) => ({
    key,
    state: "collecting" as const,
    note,
  });
  const nothing = (key: PillarKey, note: TextRef) => ({ key, state: "no_data" as const, note });
  const days: TextRef = { key: "days_of_figures", params: { days: a.daysOfData ?? 0 } };
  return {
    academy: { id: a.id, name: a.name },
    workedOutAt: world.workedOutAt,
    band: a.band,
    score: a.score,
    pack: {
      version: PACK.version,
      inForceFrom: PACK.inForceFrom,
      standards: STANDARDS.length,
      gates: STANDARDS.filter((s) => s.gate).length,
    },
    history,
    change:
      history.length > 1
        ? {
            points: history[history.length - 1]!.score - history[history.length - 2]!.score,
            pillar: MOVED_PILLAR[a.key],
          }
        : undefined,
    provisional: provisional
      ? {
          daysOfData: a.daysOfData!,
          scoreOn: scoreOn(world.now, a.daysOfData!),
          linkedOn: LINKED_ON[a.key] ?? addDays(LOCAL_TODAY, -a.daysOfData!),
          pillars: [
            collecting("licensing", days),
            collecting("people", days),
            collecting("safeguarding", days),
            collecting("health_safety", days),
            inspected
              ? collecting("facilities", { key: "first_visit_done" })
              : nothing("facilities", { key: "never_inspected" }),
            collecting("financial", { key: "policies_in_review" }),
            nothing("family", { key: "survey_opens", params: { month: "2027-01-01" } }),
          ],
        }
      : undefined,
    failedGate:
      failedPillar && failed && a.score !== null
        ? {
            pillar: failedPillar.key,
            standardKey: failed.key,
            foundOn: GATE_FOUND_ON[a.key] ?? LOCAL_TODAY,
            caseId: inCase ? caseIdOf(world, inCase.seed) : undefined,
            ifResolved: {
              score: a.score + failed.weight,
              band: bandOfScore(a.score + failed.weight),
            },
          }
        : undefined,
    selfDeclared: SELF_DECLARED[a.key]
      ? { items: SELF_DECLARED[a.key]!.items, pointsIfVerified: SELF_DECLARED[a.key]!.points }
      : undefined,
    pillars,
  };
}

// ---------------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------------

const COACH_ROLES = ["head_coach", "coach", "assistant_coach"];

function staffView(caller: Caller, a: WorldAcademy): AcademyStaffView {
  const { world } = caller;
  const members = staffMembers(world, a);
  const summary = staffSummary(a, members);
  const namedCoaches = members.filter((m) => COACH_ROLES.includes(m.roleKey));
  // Staff the sample world does not name are coaches on the register.
  const coaches = namedCoaches.length + Math.max(0, summary.total - members.length);
  const inGrace = namedCoaches.filter((m) => m.coachRegister.status === "grace").length;
  const off = namedCoaches.filter((m) => m.coachRegister.status === "not_registered").length;
  return {
    academy: { id: a.id, name: a.name },
    summary: {
      ...summary,
      coaches,
      onCoachRegister: coaches - inGrace - off,
      inGrace,
      // Adults, so no floor: only the base a rate needs.
      verifiedShare:
        summary.total >= world.profile.rateBase
          ? {
              kind: "value",
              pct: Math.round((summary.fullyVerified / summary.total) * 100),
              base: summary.total,
            }
          : { kind: "tooFew" },
    },
    registerCheckedOn: REGISTER_CHECKED_ON,
    items: [...members].sort(
      (x, y) =>
        Number(x.fullyVerified) - Number(y.fullyVerified) || x.name.en.localeCompare(y.name.en),
    ),
    total: summary.total,
  };
}

export function academiesFixture(rt: FixtureRuntime): AcademiesApi {
  return {
    listAcademies: ({ cursor, limit = 25, scope, ...query } = {}) =>
      rt.read("listAcademies", () => {
        const caller = rt.caller("academies");
        const leaves = rt.leavesFor(caller, scope);
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const q = query.q?.trim().toLowerCase();
        const box = query.bounds;
        if (
          box !== undefined &&
          (box.length !== 4 ||
            !box.every(Number.isFinite) ||
            box[0] > box[2] ||
            box[1] > box[3] ||
            box[0] < -180 ||
            box[2] > 180 ||
            box[1] < -90 ||
            box[3] > 90)
        )
          throw new ApiError("invalid_argument", "The box is west, south, east, north.", [
            { field: "bounds", message: "west, south, east, north in degrees" },
          ]);
        const added = addedIn(caller.world, rt.state, leaves).filter(
          (a) =>
            (!query.sport || a.sports.includes(query.sport)) &&
            (!query.reportsThrough || a.reportsThrough === query.reportsThrough),
        );
        const named = [
          ...new Map(
            leaves
              .flatMap((l) =>
                namedIn(caller.world, l, {
                  sport: query.sport,
                  reportsThrough: query.reportsThrough,
                }),
              )
              .map((a) => [a.id, a]),
          ).values(),
          ...added,
        ]
          .filter(
            (a) =>
              (!query.band || a.band === query.band) &&
              (!box || placedIn(a, box)) &&
              (!query.plannable ||
                (caller.official.can.planInspections && a.licence.status !== "applicant")) &&
              licenceMatches(a.licence.status, query.licenceStatus) &&
              (!q ||
                Object.values(a.name).some((n) => n.toLowerCase().includes(q)) ||
                a.licence.number.toLowerCase().includes(q)),
          )
          .sort(
            (x, y) =>
              BAND_ORDER.indexOf(x.band) - BAND_ORDER.indexOf(y.band) ||
              (x.score ?? 0) - (y.score ?? 0) ||
              x.name.en.localeCompare(y.name.en),
          );
        const sortKey = query.sort ?? "band";
        if (!REGISTER_SORTS.includes(sortKey) || !["asc", "desc"].includes(query.order ?? "asc"))
          throw new ApiError("invalid_argument", "Unknown sort.", [
            { field: "sort", message: REGISTER_SORTS.join(", ") },
          ]);
        if (sortKey !== "band" || query.order === "desc") {
          const flip = query.order === "desc" ? -1 : 1;
          // The value the list is ordered by; a row without one comes last in either direction.
          const valueOf = (a: (typeof named)[number]): string | number | undefined =>
            sortKey === "name"
              ? a.name.en.toLowerCase()
              : sortKey === "licenceExpiry"
                ? a.licence.validTo
                : sortKey === "lastInspection"
                  ? registerRow(caller, a).lastInspection?.date
                  : BAND_ORDER.indexOf(a.band) * 1000 + (a.score ?? 0);
          const keyed = named.map((a) => ({ a, v: valueOf(a) }));
          // The sort is stable, so equal values keep the default order.
          keyed.sort((x, y) =>
            x.v === undefined || y.v === undefined
              ? Number(x.v === undefined) - Number(y.v === undefined)
              : x.v < y.v
                ? -flip
                : x.v > y.v
                  ? flip
                  : 0,
          );
          named.splice(0, named.length, ...keyed.map((k) => k.a));
        }
        const start = decodeCursor(cursor, named.length);
        // The academies added in the demo are counted once, whatever the filters keep of them.
        const kept = named.filter(isAdded).length;
        const waiting = academiesWithPendingCase(rt, caller);
        return {
          items: named
            .slice(start, start + limit)
            .map((a) => registerRow(caller, a, waiting.has(a.key))),
          nextCursor: start + limit < named.length ? encodeCursor(start + limit) : undefined,
          // Every academy of the view counts; the sample world can name only some of them. A
          // search finds named academies only.
          total:
            q || box || query.plannable
              ? named.length
              : Math.max(
                  named.length - kept,
                  leaves.reduce((n, l) => n + countIn(l, query), 0),
                ) + kept,
        };
      }),

    getRegisterSummary: ({ scope } = {}) =>
      rt.read("getRegisterSummary", () => {
        const caller = rt.caller("academies");
        const leaves = rt.leavesFor(caller, scope);
        return withAdded(
          registerSummary(caller.world, leaves, caller.official.can.planLicences),
          addedIn(caller.world, rt.state, leaves),
        );
      }),

    getAcademy: ({ academyId }) =>
      rt.read("getAcademy", () => {
        const caller = rt.caller("academies");
        const added = addedById(caller, rt.state, academyId);
        if (added) return addedPage(caller, added, rt.state);
        return page(caller, academyInReach(caller, academyId), rt.state);
      }),

    getAcademyInspections: ({ academyId }) =>
      rt.read("getAcademyInspections", () => {
        const caller = rt.caller("academies");
        const added = addedById(caller, rt.state, academyId);
        if (added)
          return { academy: { id: added.id, name: added.name }, items: [], canPlan: false };
        const a = academyInReach(caller, academyId);
        const all = allInspections(rt.state);
        const items = visibleInspections(caller, LEAVES, rt.state)
          .filter((i) => i.academy === a.key)
          .map((i) => inspectionRow(caller.world, i, all))
          .sort((x, y) => y.date.localeCompare(x.date) || y.time.localeCompare(x.time));
        return {
          academy: { id: a.id, name: a.name },
          items,
          canPlan: caller.official.can.planInspections && a.licence.status !== "applicant",
        };
      }),

    addAcademyNote: (input: AddAcademyNoteInput) =>
      rt.write("addAcademyNote", input.idempotencyKey, () => {
        const caller = rt.caller("academies");
        const { world, official } = caller;
        const added = addedById(caller, rt.state, input.academyId);
        const a = added ?? academyInReach(caller, input.academyId);
        const text = (input.note ?? "").replace(/\r\n/g, "\n").trim();
        if (text.length < NOTE_LENGTH.min || text.length > NOTE_LENGTH.max)
          throw new ApiError("invalid_argument", "Some fields need another look.", [
            { field: "note", message: "Write 3 to 500 characters." },
          ]);
        // The server refuses what it can recognise as a person: it never keeps it.
        refuseAPerson("note", text);
        const stored: StoredAcademyNote = {
          id: `note_${(rt.state.academyNotes ?? []).length + 1}`,
          academy: a.id,
          by: official.key,
          at: nextNoteInstant(rt.state),
          text,
        };
        rt.state.academyNotes = [...(rt.state.academyNotes ?? []), stored];
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "decision",
          what: { key: "academy_note_added" },
          academy: added ? undefined : (a.key as AcademyKey),
          reference: a.licence.number,
        });
        return noteActivity(world, stored);
      }),

    getAddAcademyOptions: () =>
      rt.read("getAddAcademyOptions", () => {
        const { world, official } = rt.caller("academies");
        if (!official.can.planLicences)
          throw new ApiError("permission_denied", "Your role cannot add an academy.");
        return {
          areas: official.leaves.map((l) => ({
            areaId: world.areaOf[l].id,
            officeId: world.officeOf[LEAF_OFFICE[l]].id,
          })),
          sports: ADD_SPORTS,
          routes: ADD_ROUTES,
          nameLength: ADD_NAME_LENGTH,
          nextApplicationNumber: `${world.def.applicationPrefix}-${nextAddedSerial(rt.state)}`,
        };
      }),

    addAcademy: (input: AddAcademyInput) =>
      rt.write("addAcademy", input.idempotencyKey, () => {
        const caller = rt.caller("academies");
        const { world, official } = caller;
        if (!official.can.planLicences)
          throw new ApiError("permission_denied", "Your role cannot add an academy.");
        const name = (input.name ?? "").replace(/\s+/g, " ").trim();
        const leaf = leafOfArea(world, input.areaId);
        const problems: { field: string; message: string }[] = [];
        if (name.length < ADD_NAME_LENGTH.min || name.length > ADD_NAME_LENGTH.max)
          problems.push({ field: "name", message: "Write 3 to 80 characters." });
        if (!leaf || !official.leaves.includes(leaf))
          problems.push({ field: "areaId", message: "Choose an area." });
        const sports = [...new Set(input.sports ?? [])];
        if (!sports.length || sports.some((s) => !ADD_SPORTS.includes(s)))
          problems.push({ field: "sports", message: "Choose at least one sport." });
        if (!ADD_ROUTES.includes(input.reportsThrough))
          problems.push({ field: "reportsThrough", message: "Choose how it reports." });
        if (problems.length)
          throw new ApiError("invalid_argument", "Some fields need another look.", problems);
        // An academy is named, never a person.
        refuseAPerson("name", name);
        const same = name.toLowerCase();
        const taken =
          world.academies.some((a) => a.name.en.toLowerCase() === same) ||
          addedLive(rt.state).some((a) => a.name.toLowerCase() === same);
        if (taken)
          throw new ApiError(
            "failed_precondition",
            "The register already has an academy of this name.",
            [],
            "academy_exists",
          );
        // Deprecated: `addAcademy` is `startRegistration` with the contact role `other`. The
        // register's applicant and the application are made together (`fixture/applications.ts`).
        const { number } = registerApplicant(
          rt,
          caller,
          {
            name,
            areaId: input.areaId,
            sports,
            reportsThrough: input.reportsThrough,
            contactRole: "other",
          },
          "academy_added",
        );
        const [added] = addedIn(world, rt.state, official.leaves).filter(
          (a) => a.licence.number === number,
        );
        return { row: addedRegisterRow(caller, added!), applicationNumber: number };
      }),

    getScorecard: ({ academyId }) =>
      rt.read("getScorecard", () => {
        const caller = rt.caller("academies");
        return scorecard(caller, academyInReach(caller, academyId), rt.state);
      }),

    listAcademyStaff: ({ academyId }) =>
      rt.read("listAcademyStaff", () => {
        const caller = rt.caller("academies");
        return staffView(caller, academyInReach(caller, academyId));
      }),
  };
}
