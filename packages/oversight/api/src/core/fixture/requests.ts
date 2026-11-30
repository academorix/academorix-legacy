import type { RequestEntity } from "../../contracts/entities";
import type {
  AcademyPerson,
  AthleteReference,
  CloseRequestInput,
  CreateRequestInput,
  RecordAdult,
  RecordKind,
  RequestOpening,
  RequestRow,
  RequestsApi,
  RequestScope,
  RequestStatus,
  RequestTab,
  RequestView,
  SharedRecord,
} from "../../contracts/requests";
import { ApiError, type ApiFieldError } from "../errors";
import { decodeCursor, encodeCursor } from "./paging";
import { refuseAPerson } from "./academy-notes";
import { PACK, staffOf } from "./academies-data";
import { recordAudit } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY, type AcademyKey, type OfficialKey } from "./base";
import {
  nextRequestSerial,
  REQUEST_SEEDS,
  type RequestSeed,
  type StoredOpening,
  type StoredRequest,
} from "./requests-data";
import { govern, pendingApprovalIdOf, registerApplier, requireNoPending } from "./approvals";
import { academyInReach, addDays, inReach, notFound } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World } from "./world";

/*
 * REQUESTS domain on sample data. A request belongs to its academy: outside the caller's reach,
 * or for a role without the requests section, it is `not_found`. The shared record is answered
 * to the request's asker and approver only, and every answer is an opening that is kept.
 *
 * The contract's own order: the authority's approval moves a request to `awaiting_academy`, and
 * only the academy's answer (`shareRequest` / `refuseRequest` in the academy side's domain) moves it
 * to `shared` or `refused`. The demo has no shortcut: to read a record just approved, the academy
 * side is signed in as that academy's owner (the demo menu) and shares it.
 */

const KINDS: readonly {
  kind: RecordKind;
  scopes: readonly RequestScope["kind"][];
  aboutChild: boolean;
}[] = [
  { kind: "incident_report", scopes: ["record"], aboutChild: true },
  { kind: "session_register", scopes: ["date"], aboutChild: true },
  { kind: "staff_credential", scopes: ["record"], aboutChild: false },
  { kind: "complaint_file", scopes: ["record"], aboutChild: false },
];
const MAX_DAYS = 7;
const REASON = { min: 20, max: 500 } as const;
const ANSWER_DAYS = 7;

type Stored = Pick<
  FixtureState,
  "requests" | "requestDecisions" | "requestOpenings" | "requestClosures" | "academySide" | "admin"
>;

/** A request as it stands now: the sample world's or the demo's, with decisions and openings. */
export interface Req {
  serial: string;
  academy: AcademyKey;
  kind: RecordKind;
  scope: RequestSeed["scope"];
  basis: string;
  reasonText?: RequestSeed["reasonText"];
  reason?: string;
  askedBy: OfficialKey;
  askedAt: string;
  approver: OfficialKey;
  approvedAt?: string;
  status: RequestStatus;
  days: number;
  includeIdentity: boolean;
  answerBy?: string;
  shared?: { at: string; familyTold: boolean };
  refusal?: RequestSeed["refusal"];
  declined?: { at: string; by: OfficialKey; note: string };
  endedAt?: string;
  closure?: FixtureState["requestClosures"][string];
  openings: readonly StoredOpening[];
  firstOpenedAt?: string;
  readableUntil?: string;
  caseSerial?: string;
}

const addDaysToLocal = (local: string, days: number) =>
  `${addDays(local.slice(0, 10), days)}${local.slice(10)}`;

const aboutChild = (kind: RecordKind) => KINDS.find((k) => k.kind === kind)!.aboutChild;

function standing(state: Stored, base: RequestSeed | StoredRequest): Req {
  const seed = "status" in base ? base : null;
  const r: Req = seed
    ? { ...seed, openings: seed.openings ?? [] }
    : {
        ...(base as StoredRequest),
        academy: base.academy as AcademyKey,
        askedBy: base.askedBy as OfficialKey,
        approver: base.approver as OfficialKey,
        status: "awaiting_approval",
        openings: [],
      };
  const decision = state.requestDecisions[r.serial];
  if (decision && r.status === "awaiting_approval") {
    const by = decision.by as OfficialKey;
    if (decision.decision === "declined") {
      r.status = "declined";
      r.declined = { at: decision.at, by, note: decision.note ?? "" };
    } else {
      // Approved: the academy is asked, and answers in its own console.
      r.approver = by;
      r.approvedAt = decision.at;
      r.status = "awaiting_academy";
    }
  }
  const closure = state.requestClosures?.[r.serial];
  if (closure && r.status === "refused") {
    r.status = "closed";
    r.closure = closure;
  }
  // The academy's own answers (the academy's side of the demo): sharing, refusing, withdrawing.
  for (const answer of state.academySide?.requestAnswers[r.serial] ?? []) {
    if (answer.kind === "shared" && r.status === "awaiting_academy") {
      r.status = "shared";
      r.shared = { at: answer.at, familyTold: aboutChild(r.kind) };
    } else if (answer.kind === "refused" && r.status === "awaiting_academy") {
      r.status = "refused";
      r.refusal = { at: answer.at, reasonKey: "", note: answer.text };
    } else if (answer.kind === "withdrawn" && r.status === "shared") {
      r.status = "ended";
      r.endedAt = answer.at;
    }
  }
  r.openings = [...r.openings, ...(state.requestOpenings[r.serial] ?? [])];
  r.firstOpenedAt = r.openings[0]?.at;
  if (r.firstOpenedAt && r.shared)
    r.readableUntil = r.endedAt ?? addDaysToLocal(r.firstOpenedAt, r.days);
  if (r.status === "shared" && r.readableUntil && r.readableUntil <= LOCAL_NOW) {
    r.status = "ended";
    r.endedAt = r.readableUntil;
  }
  if (r.status === "awaiting_academy" && !r.answerBy && r.approvedAt)
    r.answerBy = addDays(r.approvedAt.slice(0, 10), ANSWER_DAYS);
  return r;
}

/** Every request, newest first. */
const allRequests = (state: Stored): Req[] => [
  ...[...state.requests].reverse().map((r) => standing(state, r)),
  ...REQUEST_SEEDS.map((r) => standing(state, r)),
];

export const idOf = (world: World, r: Pick<Req, "serial">) =>
  `${world.def.refs.request}-${r.serial}`;

const OPEN: readonly RequestStatus[] = ["awaiting_approval", "awaiting_academy"];
const tabOf = (status: RequestStatus): RequestTab =>
  OPEN.includes(status)
    ? "open"
    : status === "shared"
      ? "shared"
      : status === "refused"
        ? "refused"
        : "closed";

/** The requests the caller may see: their role has the section and the academy is in reach. */
function requestsIn(caller: Caller, state: Stored): Req[] {
  if (!caller.official.can.sections.includes("requests")) return [];
  return allRequests(state).filter((r) => inReach(caller, caller.world.academy(r.academy)));
}

function find(caller: Caller, id: string, state: Stored): Req {
  const r = requestsIn(caller, state).find((x) => idOf(caller.world, x) === id);
  if (!r) throw notFound();
  return r;
}

/** Every request made to one academy, newest first, as it stands now (the academy's side). */
export const requestsOfAcademy = (state: Stored, academy: AcademyKey): Req[] =>
  allRequests(state).filter((r) => r.academy === academy);

/**
 * Requests waiting for someone (an approver or the academy) or readable now: the rail's badge
 * counts the first two, an academy's page all three. Whole world: the caller cuts it to reach.
 */
export function openRequests(state: Stored, academy?: AcademyKey) {
  const all = allRequests(state).filter((r) => !academy || r.academy === academy);
  return {
    waiting: all.filter((r) => OPEN.includes(r.status)),
    readable: all.filter((r) => r.status === "shared"),
  };
}

const person = (world: World, academy: AcademyKey): AcademyPerson => ({
  name: world.def.owners[academy].name,
  initials: world.def.owners[academy].initials,
  picture: world.pictureOf(world.def.owners[academy].name),
  role: "owner",
});

const isParty = (caller: Caller, r: Req) =>
  caller.official.key === r.askedBy || caller.official.key === r.approver;

function row(caller: Caller, r: Req, state: Stored, nowMs?: number): RequestRow {
  const { world, official } = caller;
  const a = world.academy(r.academy);
  const waiting = r.status === "awaiting_approval" && official.key !== r.askedBy;
  const basis = world.def.recordBases.find((b) => b.id === r.basis) ?? world.def.recordBases[0]!;
  return {
    id: idOf(world, r),
    recordKind: r.kind,
    scope: {
      kind: r.scope.kind,
      text: r.scope.text?.(world),
      recordRef: r.scope.recordRef,
      date: r.scope.date,
    },
    academy: { id: a.id, name: a.name },
    areaId: a.areaId,
    officeId: a.officeId,
    legalBasis: basis,
    reasonText: r.reasonText?.(world),
    reason: r.reason,
    askedBy: world.officialRef(r.askedBy),
    askedAt: world.at(r.askedAt),
    approver: world.officialRef(r.approver),
    approvedAt: r.approvedAt ? world.at(r.approvedAt) : null,
    status: r.status,
    days: r.days,
    includeIdentity: r.includeIdentity,
    download: false,
    answerBy: r.answerBy,
    shared: r.shared
      ? { at: world.at(r.shared.at), by: person(world, r.academy), familyTold: r.shared.familyTold }
      : undefined,
    refusal: r.refusal
      ? {
          at: world.at(r.refusal.at),
          by: person(world, r.academy),
          reason: { key: r.refusal.reasonKey },
          note: r.refusal.note,
        }
      : undefined,
    declined: r.declined
      ? { at: world.at(r.declined.at), by: world.officialRef(r.declined.by), note: r.declined.note }
      : undefined,
    firstOpenedAt: r.firstOpenedAt ? world.at(r.firstOpenedAt) : undefined,
    readableUntil: r.readableUntil ? world.at(r.readableUntil) : undefined,
    endedAt: r.endedAt ? world.at(r.endedAt) : undefined,
    closed: r.closure
      ? {
          at: world.at(r.closure.at),
          by: world.officialRef(r.closure.by as OfficialKey),
          how: r.closure.how,
          reference: r.closure.reference,
        }
      : undefined,
    openings: r.openings.length,
    pendingApprovalId: pendingApprovalIdOf(state, "request", idOf(world, r), nowMs),
    caseId: r.caseSerial ? `${world.def.refs.case}-${r.caseSerial}` : undefined,
    can: {
      // Identity needs a senior approver: the chairman.
      approve:
        waiting &&
        official.can.approveRequests &&
        (!r.includeIdentity || official.role === "chairman"),
      decline: waiting && official.can.approveRequests,
      openView: r.status === "shared" && isParty(caller, r),
      close: r.status === "refused" && official.can.requestRecords,
    },
  };
}

/** The academy's requests as the caller may see them (none for a role without the section). */
export function requestRowsOf(caller: Caller, state: Stored, academy: AcademyKey): RequestRow[] {
  return requestsIn(caller, state)
    .filter((r) => r.academy === academy)
    .map((r) => row(caller, r, state));
}

/** A named record request for a drawer. Without the section, or outside reach: `not_found`. */
export function requestEntity(caller: Caller, id: string, state: Stored): RequestEntity {
  const r = find(caller, id, state);
  const { can, ...rest } = row(caller, r, state);
  const a = caller.world.academy(r.academy);
  return {
    kind: "request",
    ...rest,
    related: [
      { kind: "academy", id: a.id },
      ...(rest.caseId && caller.official.can.sections.includes("cases")
        ? [{ kind: "case" as const, id: rest.caseId }]
        : []),
    ],
    can: { openPage: true, ...can },
  };
}

// ---------------------------------------------------------------------------------------------
// The shared record. No builder below can put a child's name in an answer: none exists here.
// ---------------------------------------------------------------------------------------------

const adult = (world: World, academy: AcademyKey, i: number): RecordAdult => {
  const names = world.def.staff[academy];
  const n = Math.min(i, names.length - 1);
  return { name: names[n]!, role: staffOf(academy)[n]!.role, picture: world.pictureOf(names[n]!) };
};

const ownerAdult = (world: World, academy: AcademyKey): RecordAdult => {
  const { name } = world.def.owners[academy];
  return { name, role: "owner", picture: world.pictureOf(name) };
};

/** Four digits that stay the same for a request and a row, so a reference is stable. */
const digits = (serial: string, n: number) =>
  String(1000 + (([...serial].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) + n * 7919) % 9000));

const athlete = (r: Req, n = 0): AthleteReference => ({
  athleteRef: `ATH-•••• ${r.serial === "2026-0113" ? "7731" : digits(r.serial, n)}`,
  identity: r.includeIdentity ? { requested: true, redacted: true } : { requested: false },
});

export function recordOf(world: World, r: Req): SharedRecord {
  const a = world.academy(r.academy);
  const branch = { name: a.branches[0]!.name, areaId: a.branches[0]!.areaId };
  const sport = a.sports[0]!;
  if (r.kind === "incident_report") {
    // The first is the board's own (CcRequestView); any other is the same shape for its academy.
    const elite = r.serial === "2026-0113";
    const date = r.scope.date ?? "2026-11-06";
    const lead = adult(world, r.academy, elite ? 3 : 0);
    const second = adult(world, r.academy, elite ? 8 : 1);
    return {
      kind: "incident_report",
      branch,
      place: { key: "place.pitch", params: { number: 2 } },
      occurredAt: world.at(`${date}T17:20:00`),
      session: { sport, ageGroup: "U12", from: "16:30", to: "18:00" },
      incidentKind: "injury",
      reportedAs: "serious",
      athlete: athlete(r),
      staffOnDuty: [lead, second],
      atTheTime: { athletes: 14, adults: 2, withinRatio: true },
      firstAid: { by: lead, validTo: "2026-12-02", maskedReference: "2M7C" },
      familyTold: { at: "17:31", how: "phone", by: lead },
      whatHappened: {
        key: "incident.collision_in_drill",
        params: { collectedAt: "17:50", resumedAt: "17:45" },
      },
      medicalShared: false,
      changedAfter: {
        key: "incident.wider_cone_layout",
        params: { date: addDays(date, 3), number: 2 },
      },
      signOff: {
        state: "signed_off",
        at: world.at(`${addDays(date, 1)}T09:15:00`),
        by: ownerAdult(world, r.academy),
        inTime: true,
      },
    };
  }
  if (r.kind === "session_register") {
    const present = [true, true, true, false, true, true, true, true, false, true, true, true];
    return {
      kind: "session_register",
      branch,
      session: {
        sport,
        ageGroup: "U12",
        date: r.scope.date ?? LOCAL_TODAY,
        from: "16:00",
        to: "17:30",
      },
      staffOnDuty: [adult(world, r.academy, 0), adult(world, r.academy, 1)],
      athletes: present.map((here, n) => ({ ...athlete(r, n), present: here })),
      atTheTime: {
        athletes: present.filter(Boolean).length,
        adults: 2,
        withinRatio: true,
      },
    };
  }
  if (r.kind === "staff_credential") {
    // The coach of the request: the second named adult (the one the paused academy's case is about).
    const member = staffOf(r.academy)[1] ?? staffOf(r.academy)[0]!;
    const check = member.credentials.background_check;
    const status =
      check.status === "expired"
        ? "expired"
        : check.status === "in_review"
          ? "in_review"
          : check.status === "missing" || check.status === "unverified"
            ? "missing"
            : "valid";
    return {
      kind: "staff_credential",
      staff: adult(world, r.academy, 1),
      credential: "background_check",
      appliedOn: check.sentOn ?? null,
      issuedOn: status === "valid" && check.date ? addDays(check.date, -730) : null,
      validTo: status === "valid" || status === "expired" ? (check.date ?? null) : null,
      status,
      maskedReference: check.maskedReference ?? null,
      sessionsWithout: r.academy === "karate" ? 3 : 0,
    };
  }
  return {
    kind: "complaint_file",
    number: `${world.def.refs.complaint}-2026-0${digits(r.serial, 0).slice(1)}`,
    receivedOn: addDays(r.askedAt.slice(0, 10), -6),
    raisedBy: "family",
    about: { key: "complaint.session_times_changed" },
    academyAnswer: {
      on: addDays(r.askedAt.slice(0, 10), -3),
      by: ownerAdult(world, r.academy),
      text: { key: "complaint.answer_times_restored" },
    },
    state: "answered",
  };
}

const opening = (world: World, r: Req, o: StoredOpening, n: number): RequestOpening => {
  const official = world.officials.find((x) => x.key === o.by)!;
  return {
    id: `opn_${r.serial}_${n + 1}`,
    at: world.at(o.at),
    official: world.officialRef(official.key),
    role: official.role,
    readOnly: true,
  };
};

function validate(world: World, input: CreateRequestInput): ApiFieldError[] {
  const problems: ApiFieldError[] = [];
  const kind = KINDS.find((k) => k.kind === input.recordKind);
  // Medical and safeguarding records are never shared through a request: no such kind exists.
  if (!kind) problems.push({ field: "recordKind", message: "This kind of record is not offered." });
  const { recordRef, date } = input.scope ?? {};
  const ref = recordRef?.trim() ?? "";
  if (!ref && !date) problems.push({ field: "scope", message: "Name one record or one date." });
  if (ref.length > 200)
    problems.push({ field: "scope.recordRef", message: "At most 200 characters." });
  if (date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > LOCAL_TODAY))
    problems.push({ field: "scope.date", message: "A day up to today." });
  if (!world.def.recordBases.some((b) => b.id === input.legalBasisId))
    problems.push({ field: "legalBasisId", message: "Choose a legal basis." });
  const reason = input.reason?.trim() ?? "";
  refuseAPerson("reason", reason);
  if (reason.length < REASON.min || reason.length > REASON.max)
    problems.push({ field: "reason", message: `${REASON.min} to ${REASON.max} characters.` });
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > MAX_DAYS)
    problems.push({ field: "days", message: `1 to ${MAX_DAYS} days.` });
  if (input.download !== false)
    problems.push({ field: "download", message: "Download is not allowed for this record." });
  if (typeof input.includeIdentity !== "boolean")
    problems.push({ field: "includeIdentity", message: "Yes or no." });
  else if (input.includeIdentity && kind && !kind.aboutChild)
    problems.push({ field: "includeIdentity", message: "This record is not about a child." });
  if (!input.approverId)
    problems.push({ field: "approverId", message: "Choose a second approver." });
  return problems;
}

export function requestsFixture(rt: FixtureRuntime): RequestsApi {
  const approversFor = (caller: Caller, academy: AcademyKey) =>
    caller.world.officials.filter(
      (o) =>
        o.can.approveRequests &&
        o.id !== caller.official.id &&
        inReach({ world: caller.world, official: o }, caller.world.academy(academy)),
    );

  /** Every check a decision owes, in the contract's order. Nothing is written. */
  const prepareDecision = (
    caller: Caller,
    method: "approveRequest" | "declineRequest",
    input: { requestId: string; reason?: string },
  ) => {
    const { official } = caller;
    if (!official.can.approveRequests)
      throw new ApiError("permission_denied", "Your role cannot approve a request.");
    const r = find(caller, input.requestId, rt.state);
    const note = input.reason?.trim() ?? "";
    refuseAPerson("reason", note);
    const declining = method === "declineRequest";
    if (note.length > REASON.max || (declining && note.length < REASON.min))
      throw new ApiError("invalid_argument", "Some fields need another look.", [
        { field: "reason", message: `${REASON.min} to ${REASON.max} characters.` },
      ]);
    if (r.status !== "awaiting_approval")
      throw new ApiError(
        "failed_precondition",
        "This request is not waiting for approval.",
        [],
        "not_awaiting_approval",
      );
    // Four eyes: nobody approves, or declines, their own request.
    if (r.askedBy === official.key)
      throw new ApiError(
        "failed_precondition",
        "You asked for this request, so you cannot decide it.",
        [],
        "own_request",
      );
    if (!declining && r.includeIdentity && official.role !== "chairman")
      throw new ApiError(
        "failed_precondition",
        "A request for identity needs the senior approver.",
        [],
        "senior_approver_required",
      );
    requireNoPending(rt, "request", idOf(caller.world, r));
    return { r, note, declining };
  };

  /** Writes the decision (the one place a request is approved or declined). */
  const commitDecision = (
    caller: Caller,
    r: Req,
    decision: { declining: boolean; note: string },
  ) => {
    rt.state.requestDecisions = {
      ...rt.state.requestDecisions,
      [r.serial]: {
        decision: decision.declining ? "declined" : "approved",
        by: caller.official.key,
        at: LOCAL_NOW,
        note: decision.note || undefined,
      },
    };
    return row(caller, find(caller, idOf(caller.world, r), rt.state), rt.state, rt.nowMs());
  };

  const decide = (
    method: "approveRequest" | "declineRequest",
    input: { requestId: string; reason?: string; idempotencyKey: string },
  ) =>
    rt.write(method, input.idempotencyKey, () => {
      const caller = rt.caller("requests");
      const { idempotencyKey: _key, ...payload } = input;
      const { r, note, declining } = prepareDecision(caller, method, input);
      // An added chain may govern the approval: it then waits, and the request stays as it is.
      const held = declining
        ? null
        : govern(rt, caller, {
            governs: "approve_request",
            action: { kind: "approve_request" },
            subject: {
              kind: "request",
              id: idOf(caller.world, r),
              academy: r.academy,
              leaf: caller.world.academy(r.academy).leaf,
            },
            method: "approveRequest",
            payload,
            note: note || undefined,
          });
      if (held) return held;
      return commitDecision(caller, r, { declining, note });
    });

  // What the approvals engine runs, once, when the last approver says yes: the same checks and the
  // same decision, as the official who approved, against the request as it stands then.
  registerApplier(
    rt,
    "approveRequest",
    (caller, payload: { requestId: string; reason?: string }) => {
      const { r, note, declining } = prepareDecision(caller, "approveRequest", payload);
      commitDecision(caller, r, { declining, note });
    },
  );

  const close = ({ requestId, how, reference, note, idempotencyKey }: CloseRequestInput) =>
    rt.write("closeRequest", idempotencyKey, () => {
      const caller = rt.caller("requests");
      if (!caller.official.can.requestRecords)
        throw new ApiError("permission_denied", "Your role cannot close a request.");
      const r = find(caller, requestId, rt.state);
      if (r.status !== "refused")
        throw new ApiError(
          "failed_precondition",
          "This request was not refused.",
          [],
          "not_refused",
        );
      const ref = reference?.trim() ?? "";
      if (how === "legal_channel" && (ref.length < 3 || ref.length > 40))
        throw new ApiError("invalid_argument", "Some fields need another look.", [
          { field: "reference", message: "3 to 40 characters." },
        ]);
      refuseAPerson("note", note);
      if ((note?.trim().length ?? 0) > REASON.max)
        throw new ApiError("invalid_argument", "Some fields need another look.", [
          { field: "note", message: `Up to ${REASON.max} characters.` },
        ]);
      rt.state.requestClosures = {
        ...rt.state.requestClosures,
        [r.serial]: {
          by: caller.official.key,
          at: LOCAL_NOW,
          how,
          reference: how === "legal_channel" ? ref : undefined,
          note: note?.trim() || undefined,
        },
      };
      recordAudit(rt, caller, LOCAL_NOW, {
        kind: "request",
        what: { key: "request_closed", params: { how } },
        academy: r.academy,
        reference: idOf(caller.world, r),
      });
      return row(caller, find(caller, requestId, rt.state), rt.state, rt.nowMs());
    });

  /** The shared record, and the opening it writes (every call to it is an opening). */
  const openView = (requestId: string): RequestView => {
    const caller = rt.caller("requests");
    const { world, official } = caller;
    const r = find(caller, requestId, rt.state);
    // Only the two officials of the request, whatever anyone else's role.
    if (!isParty(caller, r)) throw notFound();
    if (r.status === "ended" || (r.status === "closed" && r.shared))
      throw new ApiError(
        "failed_precondition",
        "This request has ended.",
        [
          {
            field: "readableUntil",
            message: world.at(r.endedAt ?? r.readableUntil ?? LOCAL_NOW),
          },
        ],
        "expired",
      );
    if (r.status !== "shared") throw notFound();
    // Reading is an opening, and an opening is kept: on both sides and for the family.
    const mine: StoredOpening = { by: official.key, at: LOCAL_NOW };
    rt.state.requestOpenings = {
      ...rt.state.requestOpenings,
      [r.serial]: [...(rt.state.requestOpenings[r.serial] ?? []), mine],
    };
    rt.save();
    const now = find(caller, requestId, rt.state);
    const until = now.readableUntil!;
    return {
      request: row(caller, now, rt.state, rt.nowMs()),
      record: recordOf(world, now),
      watermark: { official: official.name, requestId, at: world.now },
      readableUntil: world.at(until),
      daysLeft: Math.max(
        0,
        Math.round((Date.parse(`${until}Z`) - Date.parse(`${LOCAL_NOW}Z`)) / 86_400_000),
      ),
      download: false,
      logged: [
        "authority_audit",
        "academy_log",
        aboutChild(now.kind) || now.kind === "complaint_file"
          ? "family_access_log"
          : "staff_member_log",
      ],
      opening: opening(world, now, mine, now.openings.length - 1),
    };
  };

  return {
    closeRequest: close,
    listRequests: ({ tab, cursor, limit = 25 } = {}) =>
      rt.read("listRequests", () => {
        const caller = rt.caller("requests");
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const all = requestsIn(caller, rt.state);
        const rows = all.filter((r) => !tab || tabOf(r.status) === tab);
        const start = decodeCursor(cursor, rows.length);
        const count = (t: RequestTab) => all.filter((r) => tabOf(r.status) === t).length;
        return {
          items: rows.slice(start, start + limit).map((r) => row(caller, r, rt.state, rt.nowMs())),
          nextCursor: start + limit < rows.length ? encodeCursor(start + limit) : undefined,
          total: rows.length,
          counts: {
            all: all.length,
            open: count("open"),
            shared: count("shared"),
            refused: count("refused"),
            closed: count("closed"),
          },
          summary: {
            thisYear: all.length,
            shared: all.filter((r) => r.shared).length,
            refused: count("refused"),
            open: count("open"),
            awaitingApprover: all.filter((r) => r.status === "awaiting_approval").length,
            awaitingAcademy: all.filter((r) => r.status === "awaiting_academy").length,
            readableNow: all
              .filter((r) => r.status === "shared" && r.readableUntil)
              .map((r) => ({
                id: idOf(caller.world, r),
                until: caller.world.at(r.readableUntil!),
              })),
          },
          canRequest: caller.official.can.requestRecords,
          canApprove: caller.official.can.approveRequests,
        };
      }),

    getRequestOptions: () =>
      rt.read("getRequestOptions", () => {
        const caller = rt.caller("requests");
        const { world, official } = caller;
        if (!official.can.requestRecords)
          throw new ApiError("permission_denied", "Your role cannot ask for a record.");
        return {
          recordKinds: KINDS,
          neverShared: { medical: true as const, safeguarding: true as const },
          legalBases: world.def.recordBases,
          packVersion: PACK.version,
          maxDays: MAX_DAYS,
          dayChoices: [1, 3, 7],
          reasonLength: REASON,
          downloadAllowed: false as const,
          approvers: world.officials
            .filter((o) => o.can.approveRequests && o.id !== official.id)
            .map((o) => ({
              official: world.officialRef(o.key),
              role: o.role,
              senior: o.role === "chairman",
            })),
        };
      }),

    createRequest: (input) =>
      rt.write("createRequest", input.idempotencyKey, () => {
        const caller = rt.caller("requests");
        const { world, official } = caller;
        if (!official.can.requestRecords)
          throw new ApiError("permission_denied", "Your role cannot ask for a record.");
        const a = academyInReach(caller, input.academyId);
        const problems = validate(world, input);
        if (problems.length)
          throw new ApiError("invalid_argument", "Some fields need another look.", problems);
        if (a.licence.status === "applicant")
          throw new ApiError(
            "failed_precondition",
            "An applicant has no records to share yet.",
            [],
            "no_licence_yet",
          );
        // Four eyes: a second official with the approver capability, never the asker.
        if (input.approverId === official.id)
          throw new ApiError(
            "failed_precondition",
            "You cannot approve your own request.",
            [],
            "same_approver",
          );
        const approver = approversFor(caller, a.key).find((o) => o.id === input.approverId);
        if (!approver)
          throw new ApiError(
            "failed_precondition",
            "This official cannot approve the request.",
            [],
            "approver_not_allowed",
          );
        if (input.includeIdentity && approver.role !== "chairman")
          throw new ApiError(
            "failed_precondition",
            "A request for identity needs the senior approver.",
            [],
            "senior_approver_required",
          );
        const ref = input.scope.recordRef?.trim();
        const stored: StoredRequest = {
          serial: nextRequestSerial(rt.state),
          academy: a.key,
          kind: input.recordKind,
          scope: {
            kind: ref ? "record" : "date",
            recordRef: ref || undefined,
            date: input.scope.date,
          },
          basis: input.legalBasisId,
          reason: input.reason.trim(),
          askedBy: official.key,
          askedAt: LOCAL_NOW,
          approver: approver.key,
          days: input.days,
          includeIdentity: input.includeIdentity,
        };
        rt.state.requests = [...rt.state.requests, stored];
        return row(caller, standing(rt.state, stored), rt.state, rt.nowMs());
      }),

    approveRequest: (input) => decide("approveRequest", input),
    // Declining is never held for approval: the answer is always the request.
    declineRequest: (input) => decide("declineRequest", input) as Promise<RequestRow>,

    // Deprecated: a GET that writes an opening. Kept for callers that have not moved to `openRequestView`.
    getRequestView: ({ requestId }) => rt.read("getRequestView", () => openView(requestId)),

    // The explicit write: idempotent per intent, audited, the opening is written once per key.
    openRequestView: ({ requestId, idempotencyKey }) =>
      rt.write("openRequestView", idempotencyKey, () => openView(requestId)),

    listRequestOpenings: ({ requestId }) =>
      rt.read("listRequestOpenings", () => {
        const caller = rt.caller("requests");
        const r = find(caller, requestId, rt.state);
        return r.openings.map((o, n) => opening(caller.world, r, o, n)).reverse();
      }),
  };
}
