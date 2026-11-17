import type { GovernedAction } from "../contracts/approvals";
import type {
  CaseDeadline,
  CaseEntry,
  CaseFine,
  CaseLadderStep,
  CaseOrigin,
  CaseRow,
  CasesApi,
  CaseStep,
  CaseView,
  PendingCaseStep,
  IssueCaseStepInput,
  IssueCaseStepKind,
  OpenCaseInput,
  OpenCaseOptions,
  OpenCaseSuggestion,
} from "../contracts/cases";
import type { CaseEntity } from "../contracts/entities";
import { ApiError, type ApiFieldError } from "../core/errors";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import { decodeCursor, encodeCursor } from "./paging";
import { refuseAPerson } from "./academy-notes";
import { REQUIREMENTS, standardOf, standardPoints, STANDARDS } from "./academies-data";
import { recordAudit } from "./admin-state";
import {
  govern,
  pendingApprovalIdOf,
  pendingOn,
  registerApplier,
  requireNoPending,
} from "./approvals";
import { appealPending, type AppealStanding } from "./appeals-data";
import { appealEntries } from "./appeals-parts";
import {
  LOCAL_NOW,
  LOCAL_TODAY,
  PILLAR_POINTS,
  PILLARS,
  type AcademyKey,
  type LeafSlot,
  type OfficialKey,
} from "./base";
import {
  caseFigures,
  caseLeaf,
  caseStanding,
  FIRST_OPENED_SERIAL,
  licenceAfterAppeal,
  seedsOf,
  type CaseEntrySeed,
  type CaseSeed,
  type CaseStanding,
  type StoredCaseStep,
  type StoredOpenedCase,
} from "./cases-data";
import { requirementsWithEvidence } from "./evidence-data";
import { allInspections, hiddenUntilArrival } from "./inspections-data";
import { academyInReach, addDays, gateFailed, notFound } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World, WorldOfficial } from "./world";

/*
 * CASES domain on sample data. A case belongs to the area of its academy's main branch; outside
 * the caller's reach, or for a role without the cases section, it is `not_found`. The timeline
 * is the sample world's entries followed by the steps issued in the demo, in the order issued.
 */

export const caseIdOf = (world: World, seed: CaseSeed) => `${world.def.refs.case}-${seed.serial}`;

const STEP_KINDS: readonly CaseEntry["kind"][] = [
  "opened",
  "notice",
  "warning",
  "fine_reference",
  "measure",
  "appeal",
  "closed",
];

const ISSUE_KINDS: readonly IssueCaseStepKind[] = [
  "notice",
  "warning",
  "fine_reference",
  "measure",
  "close",
];

const PERIODS = [7, 14, 30];
const DEFAULT_PERIOD: Partial<Record<IssueCaseStepKind, number>> = { notice: 7, warning: 14 };

/** The cases of named academies the caller may see, in the areas asked for. */
function casesIn(caller: Caller, leaves: readonly LeafSlot[], state: FixtureState): CaseStanding[] {
  if (!caller.official.can.sections.includes("cases")) return [];
  return seedsOf(state)
    .filter((c) => leaves.includes(caseLeaf(c)))
    .map((c) => caseStanding(state, c))
    .sort((x, y) => x.seed.serial.localeCompare(y.seed.serial));
}

/** The case with this id inside the caller's reach and role, or `not_found`. */
function find(caller: Caller, id: string, state: FixtureState): CaseStanding {
  const c = casesIn(caller, caller.official.leaves, state).find(
    (x) => caseIdOf(caller.world, x.seed) === id,
  );
  if (!c) throw notFound();
  return c;
}

/** The cases of one academy the caller may open (for the academy page and its drawer). */
export function casesOfAcademy(caller: Caller, academyKey: string, state: FixtureState) {
  return casesIn(caller, caller.official.leaves, state).filter(
    (c) => c.seed.academy === academyKey,
  );
}

/** An appeal is pending while it waits for a ruling or a decision (a late one included). */
const pendingAppeal = (c: CaseStanding) =>
  c.appeal !== undefined &&
  (c.appeal.status === "late_waiting" ||
    c.appeal.status === "in_progress" ||
    c.appeal.status === "decision_proposed");

function stepOf(c: CaseStanding): CaseStep {
  if (c.closed) return "closed";
  // An appeal is the latest thing until a further step is issued.
  if (pendingAppeal(c) && c.issued.length === 0) return "appeal";
  return c.ladder ?? "opened";
}

/** The day the committee must decide by: the filing's day plus the profile's days. */
const dueOf = (world: World, a: AppealStanding) =>
  addDays(a.filedOn, world.profile.appealDecisionDays);

const deadline = (d: { kind: CaseDeadline["kind"]; date: string }): CaseDeadline => ({
  kind: d.kind,
  date: d.date,
  passed: d.date < LOCAL_TODAY,
});

function row(
  caller: Caller,
  c: CaseStanding,
  state: FixtureState,
  nowMs: number | undefined,
): CaseRow {
  const { world } = caller;
  const a = world.academy(c.seed.academy);
  const std = standardOf(c.seed.standard);
  return {
    id: caseIdOf(world, c.seed),
    titleKey: c.seed.titleKey,
    academy: { id: a.id, name: a.name },
    areaId: a.areaId,
    officeId: a.officeId,
    place: a.place,
    standardKey: c.seed.standard,
    gate: std.gate,
    origin: c.seed.origin,
    opened: c.seed.entries.find((e) => e.kind === "opened")!.at.slice(0, 10),
    step: stepOf(c),
    ladderStep: c.ladder,
    measure: c.measure,
    appeal:
      c.appeal && pendingAppeal(c) && !c.closed
        ? {
            status: c.appeal.status === "late_waiting" ? "late" : "in_progress",
            decisionDue: dueOf(world, c.appeal),
          }
        : undefined,
    nextDeadline: c.deadline && !c.closed ? deadline(c.deadline) : null,
    note: c.closed ? undefined : c.note,
    owner: world.officialRef(c.seed.owner),
    approvalPending: pendingApprovalIdOf(state, "case", caseIdOf(world, c.seed), nowMs) !== null,
    canOpen: true,
  };
}

/** An inspection's id inside an entry, only for an official who may know of the visit. */
function visibleInspection(caller: Caller, id: string | undefined, state: FixtureState) {
  if (!id) return undefined;
  const visit = allInspections(state).find((i) => i.id === id);
  if (!visit) return undefined;
  return hiddenUntilArrival(visit) && !caller.official.can.planInspections ? undefined : visit;
}

function seedEntry(
  caller: Caller,
  c: CaseStanding,
  e: CaseEntrySeed,
  n: number,
  state: FixtureState,
): CaseEntry {
  const { world } = caller;
  const refs = world.def.refs;
  const a = world.academy(c.seed.academy);
  const branch = e.branch === undefined ? undefined : a.branches[e.branch];
  return {
    id: `${caseIdOf(world, c.seed)}:${n + 1}`,
    kind: e.kind,
    at: world.at(e.at),
    isStep: STEP_KINDS.includes(e.kind),
    text: e.text,
    reason: e.reason,
    by:
      e.by === "academy" || e.by === "system"
        ? { kind: e.by }
        : { kind: "official", official: world.officialRef(e.by) },
    issuedAt: e.issuedAt ? world.at(e.issuedAt) : undefined,
    approvedBy: e.approver ? world.officialRef(e.approver) : undefined,
    approvedAt: e.approvedAt ? world.at(e.approvedAt) : undefined,
    members: e.members?.map((m) => world.officialRef(m)),
    documents: (e.documents ?? []).map((d) => ({
      kind: d.kind,
      reference: d.serial
        ? `${d.kind === "inspection_report" ? refs.inspection : refs.measureDecision}-${d.serial}`
        : undefined,
      pages: d.pages,
      maskedReference: d.maskedReference,
    })),
    note: e.note,
    branch: branch ? { id: branch.id, name: branch.name } : undefined,
    inspectionId: visibleInspection(caller, e.inspectionId, state)?.id,
    fine: e.fine
      ? {
          reference: `${refs.fine}-${e.fine.serial}`,
          amountMinor: e.fine.amountMinor,
          currency: world.profile.fineCurrency,
          status: e.fine.status,
          dueOn: e.fine.dueOn,
        }
      : undefined,
    measure: e.measure,
    correctiveBy: e.correctiveBy,
  };
}

function issuedEntry(caller: Caller, c: CaseStanding, s: StoredCaseStep, n: number): CaseEntry {
  const { world } = caller;
  return {
    id: `${caseIdOf(world, c.seed)}:${c.seed.entries.length + n + 1}`,
    kind: s.kind === "close" ? "closed" : s.kind,
    at: world.at(s.at),
    isStep: true,
    reason: s.reason,
    by: { kind: "official", official: world.officialRef(s.by) },
    approvedBy: s.approver ? world.officialRef(s.approver) : undefined,
    approvedAt: s.approver ? world.at(s.at) : undefined,
    documents: [],
    fine: s.fine
      ? {
          reference: s.fine.reference,
          amountMinor: s.fine.amountMinor,
          currency: world.profile.fineCurrency,
          status: "unpaid",
          dueOn: s.fine.dueOn,
        }
      : undefined,
    measure: s.measure,
    correctiveBy: s.correctiveBy,
  };
}

export function caseTimeline(caller: Caller, c: CaseStanding, state: FixtureState): CaseEntry[] {
  const own = [
    ...c.seed.entries.map((e, n) => seedEntry(caller, c, e, n, state)),
    ...c.issued.map((s, n) => issuedEntry(caller, c, s, n)),
  ];
  const appeal = appealEntries(caller.world, c, state.appeals[c.seed.serial] ?? null);
  // What the appeal adds comes in its place in time; the entries before it keep their order.
  return appeal.length ? [...own, ...appeal].sort((x, y) => x.at.localeCompare(y.at)) : own;
}
const timeline = caseTimeline;

function standing(world: World, c: CaseStanding, state: FixtureState) {
  const a = world.academy(c.seed.academy);
  return {
    band: a.band,
    score: a.score,
    gateFailed: gateFailed(a),
    licenceNumber: a.licence.number,
    licenceStatus: licenceAfterAppeal(state, c.seed.academy)?.status ?? a.licence.status,
  };
}

/** The steps of a case that wait for approval, as the case shows them (never in its timeline). */
function pendingStepsOf(
  caller: Caller,
  c: CaseStanding,
  state: FixtureState,
  nowMs: number | undefined,
): PendingCaseStep[] {
  const { world } = caller;
  return pendingOn(state, "case", caseIdOf(world, c.seed), nowMs).map((a) => {
    const input = a.payload as IssueCaseStepInput;
    return {
      approvalId: a.id,
      kind: input.kind,
      state: "pending_approval" as const,
      requestedBy: world.officialRef(a.by),
      requestedAt: world.at(a.at),
      reason: String(input.reason ?? "").trim(),
      expiresAt: world.at(a.expiresAt),
    };
  });
}

function view(caller: Caller, c: CaseStanding, state: FixtureState, nowMs?: number): CaseView {
  const { world, official } = caller;
  const a = world.academy(c.seed.academy);
  const std = standardOf(c.seed.standard);
  const entries = timeline(caller, c, state);
  const base = row(caller, c, state, nowMs);
  const points = PILLAR_POINTS[a.key];
  const pillar = PILLARS.findIndex((p) => p.key === std.pillar);
  const revision = revisionOf(state, `case:${c.seed.serial}`);
  const fine: CaseFine | undefined = [...entries].reverse().find((e) => e.fine)?.fine;
  const from = visibleInspection(caller, c.seed.openedFromInspection, state);
  const measureStep = [...c.issued].reverse().find((s) => s.kind === "measure");
  const law = world.def.law;
  const articles = [
    ...(std.article ? [std.article] : []),
    ...(c.measure ? (["measures"] as const) : []),
    ...(c.appeal ? (["appeals"] as const) : []),
  ];
  const needed = world.def.secondApproverFor;
  const pendingSteps = pendingStepsOf(caller, c, state, nowMs);
  return {
    revision,
    id: base.id,
    titleKey: base.titleKey,
    academy: base.academy,
    areaId: base.areaId,
    officeId: base.officeId,
    place: base.place,
    academyStanding: standing(world, c, state),
    origin: base.origin,
    openedFromInspection: from
      ? { id: from.id, number: `${world.def.refs.inspection}-${from.serial}` }
      : undefined,
    opened: world.at(c.seed.entries.find((e) => e.kind === "opened")!.at),
    openedBy: world.officialRef(c.seed.opener),
    owner: base.owner,
    step: base.step,
    ladderStep: base.ladderStep,
    measure: base.measure,
    appeal:
      c.appeal && !c.closed
        ? {
            id: `${world.def.refs.appeal}-${c.appeal.serial}`,
            status: c.appeal.status,
            filedOn: c.appeal.filedOn,
            decisionDue: pendingAppeal(c) ? dueOf(world, c.appeal) : undefined,
            hearing: c.appeal.hearing,
          }
        : undefined,
    fine,
    nextDeadline: base.nextDeadline,
    deadlines: c.closed
      ? []
      : [
          ...(c.deadline ? [c.deadline] : []),
          ...(c.seed.otherDeadlines ?? []).filter((d) => d.kind !== c.deadline?.kind),
        ]
          .map(deadline)
          .sort((x, y) => x.date.localeCompare(y.date)),
    standard: {
      key: std.key,
      gate: std.gate,
      pillar: std.pillar,
      pillarPoints: points
        ? { points: points.points[pillar]!, weight: PILLARS[pillar]!.weight }
        : undefined,
    },
    legal: {
      pack: law.pack,
      packVersion: "3",
      references: articles.map((k) => law.articles[k]),
    },
    timeline: entries,
    publicRegister: {
      licenceStatus:
        measureStep?.measure && !c.closed
          ? measureStep.measure.kind === "suspension"
            ? "suspended"
            : "paused"
          : (licenceAfterAppeal(state, c.seed.academy)?.status ?? a.licence.status),
      band: a.band,
      measure: c.measure,
      appealInProgress: appealPending(c.appeal) && !c.closed,
      shownSince: measureStep
        ? world.at(measureStep.at)
        : c.seed.shownSince && !c.closed
          ? world.at(c.seed.shownSince)
          : undefined,
    },
    nextSteps: c.nextSteps,
    pendingSteps,
    pendingApprovalId: pendingApprovalIdOf(state, "case", base.id, nowMs),
    approverNeededFor: needed.filter((k) => c.nextSteps.includes(k)),
    approvers: approversFor(caller, c).map((o) => world.officialRef(o.key)),
    can: {
      issueStep: official.can.issueCaseSteps && !c.closed && pendingSteps.length === 0,
      approve: official.can.approveMeasures && !c.closed,
    },
  };
}

/** Officials who may be the second approver: the capability, the case in reach, not the caller. */
function approversFor({ world, official }: Caller, c: CaseStanding) {
  return world.officials.filter(
    (o) => o.id !== official.id && o.can.approveMeasures && o.leaves.includes(caseLeaf(c.seed)),
  );
}

/** A case for a drawer. `not_found` outside reach or without the cases section. */
export function caseEntity(caller: Caller, id: string, state: FixtureState): CaseEntity {
  const c = find(caller, id, state);
  const { canOpen: _canOpen, ...base } = row(caller, c, state, undefined);
  const std = standardOf(c.seed.standard);
  const a = caller.world.academy(c.seed.academy);
  const from = visibleInspection(caller, c.seed.openedFromInspection, state);
  return {
    kind: "case",
    ...base,
    pillar: std.pillar,
    academyStanding: standing(caller.world, c, state),
    latest: timeline(caller, c, state).slice(-3),
    nextSteps: c.nextSteps,
    related: [
      { kind: "academy", id: a.id },
      { kind: "area", id: a.areaId },
      { kind: "office", id: a.officeId },
      ...(from ? [{ kind: "inspection" as const, id: from.id }] : []),
    ],
    can: { openPage: true, issueStep: caller.official.can.issueCaseSteps && !c.closed },
  };
}

const BUCKET: Record<CaseLadderStep, "notice" | "warning" | "fineReference" | "measure"> = {
  notice: "notice",
  warning: "warning",
  fine_reference: "fineReference",
  measure: "measure",
};

function validate(input: IssueCaseStepInput): ApiFieldError[] {
  const problems: ApiFieldError[] = [];
  const reason = (input.reason ?? "").trim();
  refuseAPerson("reason", reason);
  if (!ISSUE_KINDS.includes(input.kind)) problems.push({ field: "kind", message: "Unknown step." });
  if (reason.length < 20 || reason.length > 500)
    problems.push({ field: "reason", message: "Write 20 to 500 characters." });
  if (input.correctivePeriodDays !== undefined && !PERIODS.includes(input.correctivePeriodDays))
    problems.push({ field: "correctivePeriodDays", message: "7, 14 or 30 days." });
  if (input.kind === "fine_reference") {
    const f = input.fineReference;
    if (!f?.reference?.trim())
      problems.push({ field: "fineReference.reference", message: "The reference is required." });
    if (!f || !Number.isInteger(f.amountMinor) || f.amountMinor <= 0)
      problems.push({ field: "fineReference.amountMinor", message: "A whole amount above 0." });
  }
  if (input.kind === "measure") {
    const m = input.measure;
    if (!m || (m.kind !== "pause_new_members" && m.kind !== "suspension"))
      problems.push({ field: "measure.kind", message: "Choose a measure." });
    if (!m?.until || !/^\d{4}-\d{2}-\d{2}$/.test(m.until) || m.until <= LOCAL_TODAY)
      problems.push({ field: "measure.until", message: "A date after today." });
  }
  return problems;
}

/** The figures of the head of the list (and of the ladder page): one place builds them. */
export function casesSummary(state: FixtureState, leaves: readonly LeafSlot[]) {
  const f = caseFigures(state, leaves);
  const named = seedsOf(state)
    .filter((s) => leaves.includes(caseLeaf(s)))
    .map((s) => caseStanding(state, s));
  const pauses = named.filter((c) => !c.closed && c.measure?.kind === "pause_new_members").length;
  return {
    open: f.open,
    byStep: {
      notice: f.notice,
      warning: f.warning,
      fine_reference: f.fineReference,
      measure: f.measure,
    },
    appeals: f.appeals,
    measuresInForce: f.measure,
    // The sample world names its pauses; the measures it does not name are suspensions.
    measureKinds: {
      pause_new_members: Math.min(pauses, f.measure),
      suspension: Math.max(0, f.measure - pauses),
    },
    lateAppeals: named.filter((c) => !c.closed && c.appeal?.status === "late_waiting").length,
    notStarted: f.notStarted,
    closedThisYear: f.closedThisYear,
  };
}

/**
 * The same figures for a list narrowed by owner, academy or words: only the cases that list can
 * name are counted, each by the very test the list applies when its tile is chosen, so a tile's
 * number is the number of rows it opens. (An unnarrowed list keeps the sample world's own totals,
 * which count cases the sample cannot name.)
 */
function narrowedSummary(cases: readonly CaseStanding[], year: string) {
  const open = cases.filter((c) => !c.closed);
  const at = (step: CaseLadderStep) => open.filter((c) => c.ladder === step).length;
  const measures = open.filter((c) => c.ladder === "measure");
  const pauses = measures.filter((c) => c.measure?.kind === "pause_new_members").length;
  return {
    open: open.length,
    byStep: {
      notice: at("notice"),
      warning: at("warning"),
      fine_reference: at("fine_reference"),
      measure: measures.length,
    },
    appeals: open.filter((c) => appealPending(c.appeal)).length,
    measuresInForce: measures.length,
    measureKinds: { pause_new_members: pauses, suspension: measures.length - pauses },
    lateAppeals: open.filter((c) => c.appeal?.status === "late_waiting").length,
    notStarted: open.filter((c) => c.ladder === null).length,
    closedThisYear: cases.filter((c) => c.closed && c.closedOn!.startsWith(year)).length,
  };
}

// ---------------------------------------------------------------------------------------------
// Opening a case
// ---------------------------------------------------------------------------------------------

const ORIGINS: readonly CaseOrigin[] = ["finding", "alert", "requirement", "complaint"];
const GROUNDS = { min: 20, max: 500 } as const;

const invalid = (details: ApiFieldError[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);

/** Officials who may own a case of an academy's area: they issue steps and see the cases section. */
const mayOwn = (o: WorldOfficial, leaf?: LeafSlot) =>
  o.can.issueCaseSteps && o.can.sections.includes("cases") && (!leaf || o.leaves.includes(leaf));

/** The grounds an academy's own record offers: what it still owes, and a failed gate. */
function suggestionsOf(caller: Caller, key: AcademyKey, state: FixtureState): OpenCaseSuggestion[] {
  const open = casesOfAcademy(caller, key, state).filter((c) => !c.closed);
  const taken = (standard: string) => open.some((c) => c.seed.standard === standard);
  const out: OpenCaseSuggestion[] = [];
  const gate = PILLAR_POINTS[key]?.gate;
  if (gate) {
    const points = standardPoints(key, gate) ?? [];
    STANDARDS.filter((x) => x.pillar === gate).forEach((x, n) => {
      if (x.gate && points[n] === 0)
        out.push({ standardKey: x.key, origin: "finding", hasOpenCase: taken(x.key) });
    });
  }
  const req = requirementsWithEvidence(state, key, REQUIREMENTS[key]);
  for (const o of req.open)
    if (o.status === "needs_academy" && !out.some((x) => x.standardKey === o.standard))
      out.push({
        standardKey: o.standard,
        origin: "requirement",
        detail: o.detail,
        hasOpenCase: taken(o.standard),
      });
  return out;
}

function openOptions(caller: Caller, academyId: string | undefined, state: FixtureState) {
  const { world, official } = caller;
  const academies = world.academies.filter(
    (a) => a.licence.status !== "applicant" && official.leaves.some((l) => l === a.leaf),
  );
  const chosen = academyId === undefined ? null : academyInReach(caller, academyId);
  const owners = [
    official,
    ...world.officials.filter(
      (o) =>
        o.id !== official.id &&
        mayOwn(o, chosen?.leaf) &&
        (chosen || o.leaves.some((l) => official.leaves.includes(l))),
    ),
  ];
  const second = world.def.secondApproverFor.filter((k): k is CaseLadderStep => k !== "close");
  const options: OpenCaseOptions = {
    academies: academies.map((a) => ({
      academy: { id: a.id, name: a.name },
      areaId: a.areaId,
      officeId: a.officeId,
      place: a.place,
    })),
    standards: STANDARDS.map((x) => ({ key: x.key, pillar: x.pillar, gate: x.gate })),
    origins: ORIGINS,
    suggestions: chosen ? suggestionsOf(caller, chosen.key, state) : [],
    owners: owners.map((o) => world.officialRef(o.key)),
    chain: { secondApproverFor: second, differentPeople: 2 },
    groundsLength: GROUNDS,
  };
  return options;
}

/** What an approval chain would call a step: the action it governs and the step it is. */
function governedBy(input: IssueCaseStepInput): {
  governs: GovernedAction;
  action: { kind: "issue_case_step" | "close_case"; step?: CaseLadderStep };
} | null {
  switch (input.kind) {
    case "notice":
    case "warning":
      return { governs: input.kind, action: { kind: "issue_case_step", step: input.kind } };
    case "fine_reference":
      return { governs: "fine", action: { kind: "issue_case_step", step: "fine_reference" } };
    case "measure":
      return {
        governs: input.measure?.kind === "suspension" ? "suspension" : "measure",
        action: { kind: "issue_case_step", step: "measure" },
      };
    case "close":
      return { governs: "close_case", action: { kind: "close_case" } };
    default:
      return null;
  }
}

export function casesFixture(rt: FixtureRuntime): CasesApi {
  /**
   * Everything that can refuse a step, in the order the contract names: the official may issue
   * steps, the case is theirs to see, the revision, the fields, a closed case, a step the ladder
   * does not allow, an approval already waiting, the second approver. Answers the case and who
   * approves it. Nothing is written.
   */
  const prepareStep = (caller: Caller, input: IssueCaseStepInput, checkToken: boolean) => {
    const { world, official } = caller;
    if (!official.can.issueCaseSteps)
      throw new ApiError("permission_denied", "Your role cannot issue a step.");
    const c = find(caller, input.caseId, rt.state);
    if (checkToken) checkRevision(rt.state, `case:${c.seed.serial}`, input.revision);
    const problems = validate(input);
    if (problems.length)
      throw new ApiError("invalid_argument", "Some fields need another look.", problems);
    if (c.closed)
      throw new ApiError("failed_precondition", "The case is closed.", [], "case_closed");
    if (!c.nextSteps.includes(input.kind))
      throw new ApiError(
        "failed_precondition",
        "The ladder does not allow this step now.",
        [],
        "step_not_allowed",
      );
    requireNoPending(rt, "case", caseIdOf(world, c.seed));
    // Four eyes: a second official with the approver capability, never the issuer.
    const needs = world.def.secondApproverFor.includes(input.kind);
    if (needs && !input.secondApproverId)
      throw new ApiError(
        "failed_precondition",
        "This step needs a second approver.",
        [],
        "approver_required",
      );
    let approver: StoredCaseStep["approver"];
    if (input.secondApproverId) {
      if (input.secondApproverId === official.id)
        throw new ApiError(
          "failed_precondition",
          "The official who issues a step cannot approve it.",
          [],
          "same_approver",
        );
      const second = approversFor(caller, c).find((o) => o.id === input.secondApproverId);
      if (!second)
        throw new ApiError(
          "failed_precondition",
          "This official cannot approve the step.",
          [],
          "approver_not_allowed",
        );
      approver = second.key;
    }
    return { c, approver };
  };

  /** Appends the step to the case (the one place a step is applied). */
  const commitStep = (
    caller: Caller,
    c: CaseStanding,
    input: IssueCaseStepInput,
    approver: StoredCaseStep["approver"],
  ) => {
    const days =
      input.kind === "notice" || input.kind === "warning"
        ? (input.correctivePeriodDays ?? DEFAULT_PERIOD[input.kind])
        : undefined;
    const step: StoredCaseStep = {
      kind: input.kind,
      at: LOCAL_NOW,
      by: caller.official.key,
      approver,
      reason: input.reason.trim(),
      correctiveBy: days ? addDays(LOCAL_TODAY, days) : undefined,
      fine:
        input.kind === "fine_reference" && input.fineReference
          ? {
              reference: input.fineReference.reference.trim(),
              amountMinor: input.fineReference.amountMinor,
              dueOn: input.fineReference.dueOn ?? addDays(LOCAL_TODAY, 30),
            }
          : undefined,
      measure: input.kind === "measure" ? input.measure : undefined,
    };
    rt.state.caseSteps = {
      ...rt.state.caseSteps,
      [c.seed.serial]: [...(rt.state.caseSteps[c.seed.serial] ?? []), step],
    };
    bumpRevision(rt.state, `case:${c.seed.serial}`);
  };

  // What the approvals engine runs, once, when the last approver says yes: the same checks and the
  // same append, as the official who asked, against the case as it stands then.
  registerApplier(
    rt,
    "issueCaseStep",
    (caller, payload: Omit<IssueCaseStepInput, "idempotencyKey">) => {
      const input = { ...payload, revision: undefined, idempotencyKey: "" } as IssueCaseStepInput;
      const { c, approver } = prepareStep(caller, input, false);
      commitStep(caller, c, input, approver);
    },
  );

  return {
    listCases: ({ scope, step, ownerId, academyId, search, cursor, limit = 25 } = {}) =>
      rt.read("listCases", () => {
        const caller = rt.caller("cases");
        const { world } = caller;
        const leaves = rt.leavesFor(caller, scope);
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const year = LOCAL_TODAY.slice(0, 4);
        const all = casesIn(caller, leaves, rt.state);
        // The words of a search match the case number, the academy's name and its licence number.
        const q = search?.trim().toLowerCase() ?? "";
        const matches = (c: CaseStanding) => {
          if (!q) return true;
          if (caseIdOf(caller.world, c.seed).toLowerCase().includes(q)) return true;
          const a = caller.world.academy(c.seed.academy);
          return (
            a.licence.number.toLowerCase().includes(q) ||
            Object.values(a.name).some((n) => n.toLowerCase().includes(q))
          );
        };
        // The cases the filters other than the tab leave: the list is a tab of these, and so are
        // the figures of the head.
        const narrowed = Boolean(ownerId || academyId || q);
        const inView = all
          .filter(matches)
          .filter((c) => !ownerId || world.officialRef(c.seed.owner).id === ownerId)
          .filter((c) => !academyId || world.academy(c.seed.academy).id === academyId);
        const named = inView
          .filter((c) => {
            if (step === "closed") return c.closed && c.closedOn!.startsWith(year);
            if (c.closed) return false;
            if (step === undefined) return true;
            if (step === "appeal") return pendingAppeal(c);
            if (step === "opened") return c.ladder === null;
            return c.ladder === step;
          })
          .map((c) => row(caller, c, rt.state, rt.nowMs()));
        const start = decodeCursor(cursor, named.length);
        const f = caseFigures(rt.state, leaves);
        const counted =
          step === undefined
            ? f.open
            : step === "closed"
              ? f.closedThisYear
              : step === "appeal"
                ? f.appeals +
                  all.filter((c) => !c.closed && c.appeal?.status === "late_waiting").length
                : step === "opened"
                  ? f.notStarted
                  : f[BUCKET[step]];
        return {
          items: named.slice(start, start + limit),
          nextCursor: start + limit < named.length ? encodeCursor(start + limit) : undefined,
          // Every case of the view counts; the sample world can name only some of them. A filter
          // by owner counts the named ones only.
          total: narrowed ? named.length : Math.max(named.length, counted),
          summary: narrowed ? narrowedSummary(inView, year) : casesSummary(rt.state, leaves),
          canIssueSteps: caller.official.can.issueCaseSteps,
          // Whoever owns a case in the scope, before the owner, tab and words narrow it.
          owners: [
            ...new Map(
              all.map((c) => world.officialRef(c.seed.owner)).map((o) => [o.id, o]),
            ).values(),
          ].sort((a, b) => a.name.en.localeCompare(b.name.en) || a.id.localeCompare(b.id)),
        };
      }),

    getCase: ({ caseId }) =>
      rt.read("getCase", () => {
        const caller = rt.caller("cases");
        return view(caller, find(caller, caseId, rt.state), rt.state, rt.nowMs());
      }),

    issueCaseStep: (input) =>
      rt.write("issueCaseStep", input.idempotencyKey, () => {
        const caller = rt.caller("cases");
        const { world, official } = caller;
        const { idempotencyKey: _key, ...payload } = input;
        const { c, approver } = prepareStep(caller, input, true);
        // An approval chain may govern this step: it then waits, and nothing is applied.
        const governs = governedBy(input);
        const held = governs
          ? govern(rt, caller, {
              governs: governs.governs,
              action: governs.action,
              subject: {
                kind: "case",
                id: caseIdOf(world, c.seed),
                academy: c.seed.academy,
                leaf: caseLeaf(c.seed),
              },
              method: "issueCaseStep",
              payload,
              note: input.reason.trim(),
              approverId: input.secondApproverId,
              amountMinor: input.fineReference?.amountMinor,
            })
          : null;
        if (held) return held;
        commitStep(caller, c, input, approver);
        return view(caller, caseStanding(rt.state, c.seed), rt.state, rt.nowMs());
      }),
    getOpenCaseOptions: ({ academyId } = {}) =>
      rt.read("getOpenCaseOptions", () => {
        const caller = rt.caller("cases");
        if (!caller.official.can.issueCaseSteps)
          throw new ApiError("permission_denied", "Your role cannot open a case.");
        return openOptions(caller, academyId, rt.state);
      }),

    openCase: (input: OpenCaseInput) =>
      rt.write("openCase", input.idempotencyKey, () => {
        const caller = rt.caller("cases");
        const { world, official } = caller;
        if (!official.can.issueCaseSteps)
          throw new ApiError("permission_denied", "Your role cannot open a case.");
        const academy = academyInReach(caller, input.academyId);
        if (academy.licence.status === "applicant")
          throw new ApiError(
            "failed_precondition",
            "An applicant has no licence to open a case on.",
            [],
            "no_licence_yet",
          );
        const problems: ApiFieldError[] = [];
        if (!STANDARDS.some((x) => x.key === input.standardKey))
          problems.push({ field: "standardKey", message: "Choose a standard." });
        if (!ORIGINS.includes(input.origin))
          problems.push({ field: "origin", message: "Choose where it comes from." });
        const grounds = (input.grounds ?? "").trim();
        refuseAPerson("grounds", grounds);
        if (grounds.length < GROUNDS.min || grounds.length > GROUNDS.max)
          problems.push({ field: "grounds", message: "Write 20 to 500 characters." });
        const owner =
          input.ownerId === undefined
            ? official
            : world.officials.find((o) => o.id === input.ownerId);
        if (!owner) problems.push({ field: "ownerId", message: "Choose an owner." });
        if (problems.length) throw invalid(problems);
        // The chain's rule: whoever owns the case proposes its steps, so they must be able to
        // issue steps for this academy's area (a second approver is then someone else).
        if (!owner || !mayOwn(owner, academy.leaf))
          throw new ApiError(
            "failed_precondition",
            "This official cannot own a case of this academy.",
            [],
            "owner_not_allowed",
          );
        const clash = casesOfAcademy(caller, academy.key, rt.state).find(
          (c) => !c.closed && c.seed.standard === input.standardKey,
        );
        if (clash)
          throw new ApiError(
            "failed_precondition",
            "A case is already open on this standard.",
            [],
            "case_exists",
          );
        const taken = (rt.state.openedCases ?? []).length;
        const stored: StoredOpenedCase = {
          serial: `2026-${String(FIRST_OPENED_SERIAL + taken).padStart(3, "0")}`,
          academy: academy.key,
          standard: input.standardKey,
          origin: input.origin,
          grounds,
          opener: official.key as OfficialKey,
          owner: owner.key as OfficialKey,
          at: LOCAL_NOW,
        };
        rt.state.openedCases = [...(rt.state.openedCases ?? []), stored];
        const seed = seedsOf(rt.state).find((x) => x.serial === stored.serial)!;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "enforcement",
          what: { key: "case_opened" },
          academy: academy.key,
          reference: caseIdOf(world, seed),
        });
        return view(caller, caseStanding(rt.state, seed), rt.state);
      }),
  };
}
