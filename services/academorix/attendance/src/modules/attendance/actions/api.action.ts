import { fromPublicId, toPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { people, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { announce, recordChange } from "#lib/realtime/changes";
import { billingPausedNow } from "#lib/billing-pause";
import { allowedOn, hasRoleOn } from "#lib/relations";
import { recordAudit } from "../functions/audit-publish.function";
import {
  IdempotencyRow,
  MarkRow,
  RegisterRow,
  type Mark,
  type Register,
} from "../../../database/entities/entities";
import { absenceStreaks, streaksToAlert } from "../functions/absence-streak.function";
import { trainingStreak } from "../functions/training-streak.function";
import {
  attendanceConflictDetected,
  attendanceRejected,
  attendanceSubmitted,
  consecutiveAbsenceDetected,
} from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { flushOutcomesSoon, outcomeMessages, stageOutcomes } from "./outbox.action";
import { settle } from "../functions/outcomes.function";
import {
  absenceAlertAfter,
  attendanceDefaultStatus,
  closeAfterHours,
} from "../listeners/settings-read.listener";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { gate } from "./gate";

/*
 * Registers. Rules (ported from the fixture adapter):
 *   - coaches of the team take attendance (`attendance.take`, own-teams); managers / front desk
 *     read it (`attendance.view`); families never see the register (not_found);
 *   - it opens 30 minutes before the start; a cancelled session has none;
 *   - a save carries the version the screen loaded — a stale one is `aborted`;
 *   - submit by the head coach (or a manager) confirms and locks; an assistant's submit waits
 *     for `lock` — or is sent back (`reject`, back to draft with a note); a confirmed register
 *     is never edited;
 *   - every write is idempotent on its key, durably (the offline queue replays for days);
 *   - a per-athlete mark carries when it was observed on the device. The newest observation of
 *     an athlete on a session stays: an older one that says something else is `aborted` (the
 *     phone lists it as a conflict), so a queued mark replayed late never overwrites a later
 *     correction, and publishes nothing to commerce.
 */

const STATUSES = ["present", "late", "absent", "excused"] as const;
const METHODS = ["manual", "qr", "nfc", "self"] as const;
const OPENS_BEFORE_MS = 30 * 60_000;
const KEY = /^[A-Za-z0-9_.:-]{8,128}$/;

export interface MarkWire {
  athleteId: string;
  status: string;
  method: string;
  note: string | null;
  minutesLate: number | null;
  firstName: string;
  lastName: string;
}

export interface AttendanceSheetWire {
  eventId: string;
  state: string;
  marks: MarkWire[];
  submittedBy: string | null;
  submittedAt: string | null;
  confirmedBy: string | null;
  /** Sent back for correction (2.61): when and why; cleared on the next submit. */
  rejectedAt: string | null;
  rejectReason: string | null;
  version: number;
  /** Confirmed registers are read-only. */
  locked: boolean;
  /** The caller may save / submit marks. */
  canTake: boolean;
  /** The caller's submit confirms (head coach / manager), and they may lock a submitted one. */
  canConfirm: boolean;
  /** The caller may correct one mark on a submitted / confirmed register (`attendance.correct`). */
  canCorrect: boolean;
  /**
   * The session the register belongs to (on `GET /attendance/:eventId`): what the register screen
   * otherwise reads from scheduling, so it works where that is closed (a suspended academy).
   */
  session?: RegisterSessionWire;
  /** The attendance settings the register screen needs (on `GET /attendance/:eventId`). */
  settings?: { defaultStatus: "rsvp" | "present" | "absent"; closeAfterHours: number };
}

export interface RegisterSessionWire {
  eventId: string;
  title: string;
  kind: string;
  status: string;
  startsAt: string;
  endsAt: string;
  venue: string;
  timeZone: string;
  teamId: string;
  teamName: string;
}

/** One of the caller's registers today (`GET /attendance/today`). */
export interface TodayRegisterWire extends RegisterSessionWire {
  /** The register's id (a register is keyed by its session). */
  registerId: string;
  state: string;
  marked: number;
  canTake: boolean;
}

const sessionWire = (s: Session): RegisterSessionWire => ({
  eventId: s.event.id,
  title: s.event.title,
  kind: s.event.kind,
  status: s.event.status,
  startsAt: s.event.startsAt,
  endsAt: s.event.endsAt,
  venue: s.event.venue,
  timeZone: s.timeZone,
  teamId: s.team.id,
  teamName: s.team.name,
});

/** The calendar day of `iso` in `timeZone` (YYYY-MM-DD). */
const dayIn = (iso: string | Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));

type Session = Awaited<ReturnType<typeof scheduling.sessionInfo>>;

function access(a: AuthData, s: Session) {
  const obj = { type: "event", id: s.event.id, scopePath: s.scopePath, ownerIds: [s.team.id] };
  const take = allowedOn(a, "attendance.take", obj);
  const view = take || allowedOn(a, "attendance.view", obj);
  const confirm =
    take && (hasRoleOn(a, "head_coach", s.scopePath) || can(a, "events.manage", s.scopePath));
  return {
    take,
    view,
    confirm: confirm || (can(a, "events.manage", s.scopePath) && view),
    correct: allowedOn(a, "attendance.correct", obj),
  };
}

async function session(eventId: string): Promise<Session> {
  return scheduling.sessionInfo({ eventId });
}

/** The register before the first save; `def` is `attendance.defaultStatus` (declined stays excused). */
export function prefill(
  s: Pick<Session, "roster" | "declined" | "confirmed">,
  def: "rsvp" | "present" | "absent" = "rsvp",
): Omit<MarkWire, "firstName" | "lastName">[] {
  const declined = new Set(s.declined);
  const confirmed = new Set(s.confirmed);
  return s.roster.map((r) => ({
    athleteId: r.athleteId,
    status: declined.has(r.athleteId)
      ? "excused"
      : def !== "rsvp"
        ? def
        : confirmed.has(r.athleteId)
          ? "present"
          : "absent",
    method: "manual",
    note: null,
    minutesLate: null,
  }));
}

async function sheet(
  em: EntityManager,
  s: Session,
  acc: ReturnType<typeof access>,
  defaultStatus: Awaited<ReturnType<typeof attendanceDefaultStatus>>,
): Promise<AttendanceSheetWire> {
  const reg = await em.findOne(RegisterRow, { eventId: s.event.id as never });
  const marks = reg ? await em.find(MarkRow, { eventId: s.event.id as never }) : [];
  const names = new Map(s.roster.map((r) => [r.athleteId, r]));
  const byAthlete = new Map(marks.map((m) => [m.athleteId as string, m]));
  const base = prefill(s, defaultStatus);
  // Roster first (in roster order), then anyone marked who has since left the roster.
  const rows = [
    ...base.map((b) => {
      const m = byAthlete.get(b.athleteId);
      return m
        ? {
            athleteId: b.athleteId,
            status: m.status,
            method: m.method,
            note: m.note ?? null,
            minutesLate: m.minutesLate ?? null,
          }
        : b;
    }),
    ...marks
      .filter((m) => !names.has(m.athleteId))
      .map((m) => ({
        athleteId: m.athleteId as string,
        status: m.status,
        method: m.method,
        note: m.note ?? null,
        minutesLate: m.minutesLate ?? null,
      })),
  ];
  return {
    eventId: s.event.id,
    state: reg?.state ?? "draft",
    marks: rows.map((m) => ({
      ...m,
      firstName: names.get(m.athleteId)?.firstName ?? "",
      lastName: names.get(m.athleteId)?.lastName ?? "",
    })),
    submittedBy: reg?.submittedBy ?? null,
    submittedAt: reg?.submittedAt?.toISOString() ?? null,
    confirmedBy: reg?.confirmedBy ?? null,
    rejectedAt: reg?.rejectedAt?.toISOString() ?? null,
    rejectReason: reg?.rejectReason ?? null,
    version: reg?.version ?? 0,
    locked: reg?.state === "confirmed",
    canTake: acc.take && reg?.state !== "confirmed",
    canConfirm: acc.confirm,
    canCorrect: acc.correct,
  };
}

/**
 * A write under a durable idempotency key: the key row and the write commit together, so a
 * replay (even concurrent, even days later) returns the first result and changes nothing.
 */
export async function durable<T>(
  a: AuthData & { tenantID: string },
  op: string,
  key: string | undefined,
  write: (em: EntityManager) => Promise<T>,
): Promise<{ result: T; fresh: boolean }> {
  if (!key)
    throw coded.invalidArgument("idempotency_key_required", "Idempotency-Key header is required");
  if (!KEY.test(key))
    throw coded.invalidArgument(
      "idempotency_key_invalid",
      "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
    );
  const orm = await getOrm();
  return withTenant(orm, a, async (em) => {
    await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
      `attendance:${a.tenantID}:${op}:${key}`,
    ]);
    const hit = await em.findOne(IdempotencyRow, { op, key });
    if (hit) return { result: hit.response as T, fresh: false };
    const result = await write(em);
    em.create(IdempotencyRow, {
      op,
      key,
      tenantId: a.tenantID as never,
      response: JSON.parse(JSON.stringify(result ?? null)),
      createdAt: new Date(),
    });
    await em.flush();
    return { result, fresh: true };
  });
}

export async function ensureRegister(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  s: Session,
): Promise<Register> {
  const reg = await em.findOne(RegisterRow, { eventId: s.event.id as never });
  if (reg) return reg;
  const now = new Date();
  const created = em.create(RegisterRow, {
    eventId: s.event.id as never,
    tenantId: a.tenantID as never,
    scopeId: toPublicId("scope", fromPublicId("team", s.team.id)) as never,
    scopePath: s.scopePath,
    teamId: s.team.id as never,
    state: "draft",
    submittedBy: null,
    submittedAt: null,
    confirmedBy: null,
    confirmedAt: null,
    version: 0,
    createdAt: now,
    updatedAt: now,
  });
  // Pre-filled marks become real rows on the first save.
  for (const m of prefill(s, await attendanceDefaultStatus(a.tenantID, s.team.id)))
    em.create(MarkRow, {
      eventId: s.event.id as never,
      athleteId: m.athleteId as never,
      tenantId: a.tenantID as never,
      scopeId: created.scopeId,
      scopePath: s.scopePath,
      status: m.status,
      method: m.method,
      note: null,
      minutesLate: null,
      updatedBy: a.userID as never,
      updatedAt: now,
    });
  return created;
}

function checkOpen(s: Session) {
  if (s.event.status === "cancelled")
    throw coded.failedPrecondition(
      "attendance_this_session_was_cancelled",
      "this session was cancelled",
    );
  if (Date.parse(s.event.startsAt) - OPENS_BEFORE_MS > Date.now())
    throw coded.failedPrecondition(
      "attendance_opens_30_minutes_before",
      "attendance opens 30 minutes before the start",
    );
}

/** `attendance.closeAfterHours` after the start the register closes for coaches; managers may still correct it. */
async function checkNotClosed(a: AuthData & { tenantID: string }, s: Session) {
  if (can(a, "events.manage", s.scopePath)) return;
  const hours = await closeAfterHours(a.tenantID);
  if (Date.now() > Date.parse(s.event.startsAt) + hours * 3_600_000)
    throw coded.failedPrecondition(
      "attendance_closed_hours_after_start",
      `attendance closed ${hours} hours after the start; ask a manager to correct it`,
    );
}

export interface MarkInput {
  athleteId: string;
  status: string;
  method?: string;
  note?: string | null;
  minutesLate?: number | null;
}

function checkMark(m: MarkInput, roster: Set<string>) {
  if (!roster.has(m.athleteId))
    throw coded.invalidArgument(
      "attendance_mark_for_athlete_not",
      "mark for an athlete not on this roster",
    );
  if (!(STATUSES as readonly string[]).includes(m.status))
    throw coded.invalidArgument(
      "attendance_unknown_attendance_status",
      "unknown attendance status",
    );
  if (m.method && !(METHODS as readonly string[]).includes(m.method))
    throw coded.invalidArgument("attendance_unknown_method", "unknown method");
  if (m.minutesLate !== undefined && m.minutesLate !== null) {
    if (m.status !== "late")
      throw coded.invalidArgument(
        "attendance_minutes_late_only_goes",
        "minutes late only goes with a late mark",
      );
    if (!Number.isInteger(m.minutesLate) || m.minutesLate < 1 || m.minutesLate > 600)
      throw coded.invalidArgument("attendance_minutes_late_is_1_600", "minutes late is 1–600");
  }
  if (m.note && m.note.length > 280)
    throw coded.invalidArgument(
      "attendance_keep_notes_under_280_characters",
      "keep notes under 280 characters",
    );
}

/**
 * When a queued mark was observed. No time = now (a mark made online). With the device's send
 * time (`sentAt`) the observation is first moved onto the server's clock. A time still ahead of
 * the server's clock counts as now, so a phone with a fast clock can't lock out later marks; there
 * is no lower bound (the queue replays for days) because an old mark only ever loses.
 */
export function observedAtOrNow(
  iso: string | null | undefined,
  now = Date.now(),
  sentAt?: string | null,
): Date {
  if (iso == null) return new Date(now);
  const t = Date.parse(iso);
  if (Number.isNaN(t))
    throw coded.invalidArgument(
      "attendance_observedat_must_be_iso_date_time",
      "observedAt must be an ISO date-time",
    );
  // A device clock that runs fast or slow (review F1): the device's own send time says by how
  // much, so shift its observation onto the server's clock before the cap.
  let skew = 0;
  if (sentAt != null) {
    const sent = Date.parse(sentAt);
    if (Number.isNaN(sent))
      throw coded.invalidArgument(
        "attendance_sentat_must_be_iso_date_time",
        "sentAt must be an ISO date-time",
      );
    skew = now - sent;
  }
  return new Date(Math.min(t + skew, now));
}

/** A queued mark loses when the athlete's mark was observed after it. */
export function isStaleObservation(
  row: Pick<Mark, "observedAt"> | undefined,
  observed: Date,
): boolean {
  return !!row?.observedAt && row.observedAt.getTime() > observed.getTime();
}

/**
 * Write one mark. `observedAt` is set when the write is an observation of this athlete: always
 * for a per-athlete mark (`observed`), and for a register save only on the marks it changes (a
 * full register carries every row, most of them untouched).
 */
export function applyMark(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  reg: Register,
  existing: Map<string, Mark>,
  m: MarkInput,
  observed?: Date,
) {
  const row = existing.get(m.athleteId);
  const now = new Date();
  const values = {
    status: m.status,
    method: m.method ?? "manual",
    note: m.note?.trim() || null,
    minutesLate: m.status === "late" ? (m.minutesLate ?? null) : null,
    updatedBy: a.userID as never,
    updatedAt: now,
  };
  if (row) {
    const changed =
      row.status !== values.status ||
      row.method !== values.method ||
      (row.note ?? null) !== values.note ||
      (row.minutesLate ?? null) !== values.minutesLate;
    Object.assign(row, values);
    if (observed || changed) row.observedAt = observed ?? now;
  } else
    em.create(MarkRow, {
      eventId: reg.eventId,
      athleteId: m.athleteId as never,
      tenantId: a.tenantID as never,
      scopeId: reg.scopeId,
      scopePath: reg.scopePath,
      ...values,
      observedAt: observed ?? now,
    });
}

/**
 * Settle a submitted register's marks (spec 058 E.13): what commerce has not been told yet, staged
 * in the write's own transaction (`./outbox`), so the outcomes commit with the marks' revisions or
 * not at all and are published after commit (the relay cron covers a crash). A draft owes nothing.
 * `billingPaused` is read before the transaction (D6: the pause state at the act).
 */
async function settleRegister(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  s: Session,
  reg: Register,
  source: "correction" | "register_edit",
  billingPaused: boolean | undefined,
): Promise<void> {
  if (reg.state === "draft") return;
  const marks = await em.find(MarkRow, { eventId: reg.eventId as never });
  const out = settle(reg.eventId, marks);
  await em.flush();
  if (!out.length) return;
  const messages = outcomeMessages(
    a.tenantID,
    { eventId: s.event.id, teamId: s.team.id, scopePath: s.scopePath, startsAt: s.event.startsAt },
    out,
    source,
    billingPaused,
    new Date().toISOString(),
  );
  await stageOutcomes(em, a.tenantID, messages);
}

/** D6: commerce bills a mark by the academy's pause state at the mark; read before the write. */
const pausedAtAct = (a: AuthData & { tenantID: string }) =>
  billingPausedNow((r) => tenancy.planState(r), a.tenantID);

async function afterSubmit(
  a: AuthData & { tenantID: string },
  s: Session,
  w: AttendanceSheetWire,
  idempotencyKey: string,
) {
  if (w.state !== "submitted" && w.state !== "confirmed") return;
  const counts = { present: 0, late: 0, absent: 0, excused: 0 };
  for (const m of w.marks) counts[m.status as keyof typeof counts]++;
  await attendanceSubmitted.publish({
    version: 1,
    dedupeKey: `${w.state}:${w.eventId}:${w.version}`,
    tenantId: a.tenantID,
    eventId: w.eventId,
    teamId: s.team.id,
    scopePath: s.scopePath,
    state: w.state,
    counts,
    absentAthleteIds: w.marks.filter((m) => m.status === "absent").map((m) => m.athleteId),
    occurredAt: new Date().toISOString(),
    marks: w.marks.map((m) => ({
      athleteId: m.athleteId,
      status: m.status as "present" | "late" | "absent" | "excused",
      rsvp: s.confirmed.includes(m.athleteId)
        ? "confirmed"
        : s.declined.includes(m.athleteId)
          ? "declined"
          : "pending",
      minutesLate: m.minutesLate,
    })),
  });
  await recordAudit(a, a.tenantID, {
    action:
      w.state === "confirmed" ? "attendance_register.locked" : "attendance_register.submitted",
    scopePath: s.scopePath,
    target: {
      type: "attendance_register",
      id: w.eventId,
      label: s.event.title,
      eventId: w.eventId,
    },
    changes: [{ field: "counts", after: counts, class: "public" }],
    idempotencyKey,
  });
  if (w.state === "confirmed") await detectAbsenceStreaks(a, s, w);
}

/**
 * 2.61 (b): on a confirmed register, count each absent athlete's trailing unexcused absences
 * across the team's confirmed registers (by when each register was opened) and publish
 * `consecutive-absence-detected` when the streak reaches `attendance.absenceAlertAfter`.
 * Drafts and submitted registers never count.
 */
async function detectAbsenceStreaks(
  a: AuthData & { tenantID: string },
  s: Session,
  w: AttendanceSheetWire,
) {
  const absent = w.marks.filter((m) => m.status === "absent").map((m) => m.athleteId);
  if (absent.length === 0) return;
  const threshold = await absenceAlertAfter(a.tenantID);
  const { order, marks } = await withTenant(await getOrm(), a, async (em) => {
    const cur = await em.findOne(
      RegisterRow,
      { eventId: w.eventId as never },
      { filters: { scope: false } },
    );
    if (!cur) return { order: [] as string[], marks: [] };
    // shortcut: the last 50 confirmed registers bound the streak; raise if the threshold ever can.
    const regs = await em.find(
      RegisterRow,
      { teamId: cur.teamId, state: "confirmed", createdAt: { $lte: cur.createdAt } },
      { orderBy: { createdAt: "desc" }, limit: 50, filters: { scope: false } },
    );
    const newestFirst = regs.map((r) => r.eventId as string);
    const rows = await em.find(
      MarkRow,
      { eventId: { $in: newestFirst as never[] }, athleteId: { $in: absent as never[] } },
      { filters: { scope: false } },
    );
    return {
      order: newestFirst,
      marks: rows.map((m) => ({
        eventId: m.eventId as string,
        athleteId: m.athleteId as string,
        status: m.status,
      })),
    };
  });
  const coachUserIds = [...new Set([w.submittedBy, w.confirmedBy].filter((x) => x !== null))];
  for (const athleteId of streaksToAlert(absenceStreaks(order, marks, absent), threshold))
    await consecutiveAbsenceDetected.publish({
      version: 1,
      dedupeKey: `absence-streak:${w.eventId}:${athleteId}`,
      tenantId: a.tenantID,
      athleteId,
      teamId: s.team.id,
      teamName: s.team.name,
      scopePath: s.scopePath,
      eventId: w.eventId,
      count: threshold,
      coachUserIds,
      occurredAt: new Date().toISOString(),
    });
}

// --- endpoints ----------------------------------------------------------------------------------

/** The register for a session (pre-filled from RSVPs until the first save). */
export const attendance = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/attendance/:eventId",
  },
  async ({ eventId }: { eventId: string }): Promise<AttendanceSheetWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const s = await session(eventId).catch(() => {
        throw coded.notFound("attendance_session_not_found", "session not found");
      });
      // Read before the transaction: no settings call while a connection is held.
      const dflt = await attendanceDefaultStatus(a.tenantID, s.team.id);
      const acc = access(a, s);
      if (!acc.view) throw coded.notFound("attendance_session_not_found", "session not found");
      const closeAfter = await closeAfterHours(a.tenantID);
      const orm = await getOrm();
      const out = await withTenant(orm, a, (em) => sheet(em, s, acc, dflt));
      return {
        ...out,
        session: sessionWire(s),
        settings: { defaultStatus: dflt, closeAfterHours: closeAfter },
      };
    }),
);

/**
 * `GET /attendance/today` — the caller's registers today: the sessions starting today (in each
 * session's own time zone) whose register they may take, with the register's state. What the
 * coach's Today screen needs to open a register, without scheduling's event list (closed while an
 * academy is suspended). Safety read.
 */
export const myRegistersToday = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/attendance/today",
  },
  async (): Promise<{ registers: TodayRegisterWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const now = Date.now();
      // Today's sessions only (the academy's local day) and only under the caller's own grants:
      // avoid loading a busy academy's unrelated sessions. The internal read pages every match.
      const { sessions } = await scheduling.sessionsBetween({
        from: new Date(now - 26 * 3_600_000).toISOString(),
        to: new Date(now + 26 * 3_600_000).toISOString(),
        startingToday: true,
        mine: true,
      });
      const mine = sessions.filter(
        (s) =>
          s.event.status !== "cancelled" &&
          dayIn(s.event.startsAt, s.timeZone) === dayIn(new Date(now), s.timeZone) &&
          access(a, s).take,
      );
      if (!mine.length) return { registers: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const ids = mine.map((s) => s.event.id);
        const regs = new Map(
          (await em.find(RegisterRow, { eventId: { $in: ids as never[] } })).map((r) => [
            r.eventId as string,
            r,
          ]),
        );
        const marks = await em.find(MarkRow, { eventId: { $in: ids as never[] } });
        return {
          registers: mine.map((s) => {
            const reg = regs.get(s.event.id);
            return {
              ...sessionWire(s),
              registerId: s.event.id,
              state: reg?.state ?? "draft",
              marked: marks.filter((m) => m.eventId === s.event.id).length,
              canTake: reg?.state !== "confirmed",
            };
          }),
        };
      });
    }),
);

interface SaveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  eventId: string;
  marks: MarkInput[];
  /** The version the screen loaded (0 for a register not saved yet). */
  version: number;
  submit: boolean;
}

/** Save marks (and optionally submit). A stale `version` is `aborted`; replays return the first result. */
export const saveAttendance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/attendance/:eventId",
    tags: ["safety-always"],
  },
  async (req: SaveRequest): Promise<AttendanceSheetWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const s = await session(req.eventId).catch(() => {
        throw coded.notFound("attendance_session_not_found", "session not found");
      });
      // Read before the transaction: no settings call while a connection is held.
      const dflt = await attendanceDefaultStatus(a.tenantID, s.team.id);
      const acc = access(a, s);
      if (!acc.view) throw coded.notFound("attendance_session_not_found", "session not found");
      if (!acc.take)
        throw coded.permissionDenied(
          "attendance_only_this_team_s_coaches_take",
          "only this team's coaches take attendance",
        );
      checkOpen(s);
      await checkNotClosed(a, s);
      const roster = new Set(s.roster.map((r) => r.athleteId));
      for (const m of req.marks) checkMark(m, roster);
      const billingPaused = await pausedAtAct(a);
      const { result, fresh } = await durable(
        a,
        "saveAttendance",
        req.idempotencyKey,
        async (em) => {
          const reg = await ensureRegister(em, a, s);
          await em.flush();
          if (reg.state === "confirmed")
            throw coded.failedPrecondition(
              "attendance_is_already_confirmed",
              "attendance is already confirmed",
            );
          if (reg.version !== req.version)
            throw coded.aborted(
              "attendance_someone_else_updated_this_register_reload",
              "someone else updated this register — reload and try again",
            );
          const existing = new Map(
            (await em.find(MarkRow, { eventId: reg.eventId as never })).map((m) => [
              m.athleteId as string,
              m,
            ]),
          );
          for (const m of req.marks) applyMark(em, a, reg, existing, m);
          const now = new Date();
          if (req.submit) {
            reg.state = acc.confirm ? "confirmed" : "submitted";
            reg.submittedBy = a.userID as never;
            reg.submittedAt = now;
            reg.rejectedBy = null;
            reg.rejectedAt = null;
            reg.rejectReason = null;
            if (acc.confirm) {
              reg.confirmedBy = a.userID as never;
              reg.confirmedAt = now;
            }
          }
          reg.version += 1;
          reg.updatedAt = now;
          await em.flush();
          await settleRegister(em, a, s, reg, "register_edit", billingPaused);
          return sheet(em, s, acc, dflt);
        },
      );
      if (fresh) {
        await flushOutcomesSoon(a.tenantID);
        if (req.submit) await afterSubmit(a, s, result, req.idempotencyKey);
        else
          await recordAudit(a, a.tenantID, {
            action: "attendance_register.saved",
            scopePath: s.scopePath,
            target: {
              type: "attendance_register",
              id: s.event.id,
              label: s.event.title,
              eventId: s.event.id,
            },
            changes: [{ field: "marks", after: req.marks.length, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
        await announce(
          recordChanged.publish(
            recordChange(a.tenantID, s.scopePath, "attendance", s.event.id, "update"),
          ),
        );
      }
      return result;
    }),
);

interface MarkRequest extends MarkInput {
  idempotencyKey: Header<"Idempotency-Key">;
  eventId: string;
  /**
   * When the device took the mark (ISO date-time): the offline queue sends when the coach made
   * the mark, not when it got through. Omitted = now (an online mark).
   */
  observedAt?: string;
  /** Spec 058 E.31's name for `observedAt`, sent by builds before row 13. */
  recordedAt?: string | null;
  /**
   * The device's clock when it sent this request (ISO). With it, the server corrects a device
   * clock that runs fast or slow: `observedAt + (server now − sentAt)`, never in the future.
   */
  sentAt?: string;
}

type MarkStatusName = "present" | "late" | "absent" | "excused";

/**
 * Spec 058 E.31: an offline mark that lost to the register; null = it applies normally. It loses
 * when the register is confirmed, or when the athlete's mark on the register was observed after
 * it (per-mark `observed_at`, row 13) and says something else. An online mark never loses.
 */
export function offlineConflict(
  prior: (Pick<Mark, "observedAt"> & { status: string }) | undefined,
  incoming: string,
  observed: Date | null,
  confirmed: boolean,
): { kept: MarkStatusName; reason: "newer_mark" | "register_confirmed" } | null {
  if (!observed || !prior || prior.status === incoming) return null;
  if (confirmed) return { kept: prior.status as MarkStatusName, reason: "register_confirmed" };
  if (isStaleObservation(prior, observed))
    return { kept: prior.status as MarkStatusName, reason: "newer_mark" };
  return null;
}

/**
 * One athlete's mark (the quick "late" / "absent" actions and the offline queue's unit). No
 * register version: marks for different athletes never conflict. For the same athlete the
 * newest observation stays: an offline mark observed before the one on the register that says
 * something else is kept out and goes to commerce's exceptions queue (E.31, no error), as is one
 * that arrives after the register is confirmed; one that agrees is a no-op. An online mark on a
 * confirmed register is refused.
 */
export const markAthlete = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/attendance/:eventId/marks",
    tags: ["safety-always"],
  },
  async (req: MarkRequest): Promise<AttendanceSheetWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const s = await session(req.eventId).catch(() => {
        throw coded.notFound("attendance_session_not_found", "session not found");
      });
      // Read before the transaction: no settings call while a connection is held.
      const dflt = await attendanceDefaultStatus(a.tenantID, s.team.id);
      const acc = access(a, s);
      if (!acc.view) throw coded.notFound("attendance_session_not_found", "session not found");
      if (!acc.take)
        throw coded.permissionDenied(
          "attendance_only_this_team_s_coaches_take",
          "only this team's coaches take attendance",
        );
      checkOpen(s);
      await checkNotClosed(a, s);
      checkMark(req, new Set(s.roster.map((r) => r.athleteId)));
      // The device's time (observedAt, or E.31's recordedAt), clock-corrected by sentAt; null for
      // an online mark, which is observed now and never an offline conflict.
      const deviceTime = req.observedAt ?? req.recordedAt ?? undefined;
      const observed = observedAtOrNow(deviceTime, Date.now(), req.sentAt);
      const offline = deviceTime === undefined ? null : observed;
      const billingPaused = await pausedAtAct(a);
      let conflict: ReturnType<typeof offlineConflict> = null;
      const { result, fresh } = await durable(a, "markAthlete", req.idempotencyKey, async (em) => {
        const reg = await ensureRegister(em, a, s);
        await em.flush();
        const existing = new Map(
          (
            await em.find(MarkRow, {
              eventId: reg.eventId as never,
              athleteId: req.athleteId as never,
            })
          ).map((m) => [m.athleteId as string, m]),
        );
        const current = existing.get(req.athleteId);
        // E.31: an offline mark that lost to the register is kept out of it (units move once) and
        // reported for review instead of failing the device's sync.
        conflict = offlineConflict(current, req.status, offline, reg.state === "confirmed");
        if (conflict) return sheet(em, s, acc, dflt);
        if (reg.state === "confirmed")
          throw coded.failedPrecondition(
            "attendance_is_already_confirmed",
            "attendance is already confirmed",
          );
        // Older and in agreement with the register: nothing to write.
        if (isStaleObservation(current, observed)) return sheet(em, s, acc, dflt);
        applyMark(em, a, reg, existing, req, observed);
        reg.version += 1;
        reg.updatedAt = new Date();
        await em.flush();
        await settleRegister(em, a, s, reg, "register_edit", billingPaused);
        return sheet(em, s, acc, dflt);
      });
      if (fresh) await flushOutcomesSoon(a.tenantID);
      const lost = conflict as ReturnType<typeof offlineConflict>;
      if (fresh && lost)
        await attendanceConflictDetected.publish({
          version: 1,
          dedupeKey: `conflict:${s.event.id}:${req.athleteId}:${req.idempotencyKey}`,
          tenantId: a.tenantID,
          eventId: s.event.id,
          athleteId: req.athleteId,
          teamId: s.team.id,
          scopePath: s.scopePath,
          keptStatus: lost.kept,
          incomingStatus: req.status as MarkStatusName,
          reason: lost.reason,
          recordedAt: observed.toISOString(),
          occurredAt: new Date().toISOString(),
        });
      await announce(
        recordChanged.publish(
          recordChange(a.tenantID, s.scopePath, "attendance", s.event.id, "update"),
        ),
      );
      return result;
    }),
);

/**
 * Send a submitted register back for correction (head coach / manager, 2.61): back to draft
 * with who / when / why, version bumped, the submitter notified. Only from `submitted`; a
 * confirmed register is never reopened; the note is required.
 */
export const rejectAttendance = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/attendance/:eventId/reject" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    eventId: string;
    reason: string;
  }): Promise<AttendanceSheetWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const s = await session(req.eventId).catch(() => {
        throw coded.notFound("attendance_session_not_found", "session not found");
      });
      // Read before the transaction: no settings call while a connection is held.
      const dflt = await attendanceDefaultStatus(a.tenantID, s.team.id);
      const acc = access(a, s);
      if (!acc.view) throw coded.notFound("attendance_session_not_found", "session not found");
      if (!acc.confirm)
        throw coded.permissionDenied(
          "attendance_only_head_coach",
          "only the head coach or a manager sends a register back",
        );
      const reason = (req.reason ?? "").trim();
      if (!reason)
        throw coded.invalidArgument(
          "attendance_say_what_needs_correcting",
          "say what needs correcting",
        );
      if (reason.length > 280)
        throw coded.invalidArgument(
          "attendance_keep_note_under_280_characters",
          "keep the note under 280 characters",
        );
      const { result, fresh } = await durable(
        a,
        "rejectAttendance",
        req.idempotencyKey,
        async (em) => {
          const reg = await em.findOne(RegisterRow, { eventId: req.eventId as never });
          if (reg?.state === "confirmed")
            throw coded.failedPrecondition(
              "attendance_confirmed_register_cannot_be_sent",
              "a confirmed register cannot be sent back",
            );
          if (!reg || reg.state !== "submitted")
            throw coded.failedPrecondition(
              "attendance_only_submitted_register_can_be",
              "only a submitted register can be sent back",
            );
          const submittedBy = (reg.submittedBy as string | null) ?? null;
          const now = new Date();
          reg.state = "draft";
          reg.submittedBy = null;
          reg.submittedAt = null;
          reg.rejectedBy = a.userID as never;
          reg.rejectedAt = now;
          reg.rejectReason = reason;
          reg.version += 1;
          reg.updatedAt = now;
          await em.flush();
          return { sheet: await sheet(em, s, acc, dflt), submittedBy };
        },
      );
      if (fresh) {
        if (result.submittedBy)
          await attendanceRejected.publish({
            version: 1,
            dedupeKey: `rejected:${req.eventId}:${result.sheet.version}`,
            tenantId: a.tenantID,
            eventId: req.eventId,
            teamId: s.team.id,
            scopePath: s.scopePath,
            title: s.event.title,
            submittedBy: result.submittedBy,
            rejectedBy: a.userID,
            reason,
            occurredAt: new Date().toISOString(),
          });
        await recordAudit(a, a.tenantID, {
          action: "attendance_register.rejected",
          scopePath: s.scopePath,
          target: {
            type: "attendance_register",
            id: s.event.id,
            label: s.event.title,
            eventId: s.event.id,
          },
          changes: [{ field: "state", before: "submitted", after: "draft", class: "public" }],
          reason,
          idempotencyKey: req.idempotencyKey,
        });
        await announce(
          recordChanged.publish(
            recordChange(a.tenantID, s.scopePath, "attendance", s.event.id, "update"),
          ),
        );
      }
      return result.sheet;
    }),
);

/** Confirm + lock a submitted register (head coach / manager). A second call is a no-op. */
export const lockAttendance = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/attendance/:eventId/lock" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    eventId: string;
  }): Promise<AttendanceSheetWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const s = await session(req.eventId).catch(() => {
        throw coded.notFound("attendance_session_not_found", "session not found");
      });
      // Read before the transaction: no settings call while a connection is held.
      const dflt = await attendanceDefaultStatus(a.tenantID, s.team.id);
      const acc = access(a, s);
      if (!acc.view) throw coded.notFound("attendance_session_not_found", "session not found");
      if (!acc.confirm)
        throw coded.permissionDenied(
          "attendance_only_head_coach_or_2",
          "only the head coach or a manager confirms attendance",
        );
      const { result, fresh } = await durable(
        a,
        "lockAttendance",
        req.idempotencyKey,
        async (em) => {
          const reg = await em.findOne(RegisterRow, { eventId: req.eventId as never });
          if (!reg || reg.state === "draft")
            throw coded.failedPrecondition(
              "attendance_submit_register_first",
              "submit the register first",
            );
          if (reg.state !== "confirmed") {
            const now = new Date();
            reg.state = "confirmed";
            reg.confirmedBy = a.userID as never;
            reg.confirmedAt = now;
            reg.version += 1;
            reg.updatedAt = now;
            await em.flush();
          }
          return sheet(em, s, acc, dflt);
        },
      );
      if (fresh) {
        await afterSubmit(a, s, result, req.idempotencyKey);
        await announce(
          recordChanged.publish(
            recordChange(a.tenantID, s.scopePath, "attendance", s.event.id, "update"),
          ),
        );
      }
      return result;
    }),
);

interface CorrectRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  eventId: string;
  athleteId: string;
  status: string;
  minutesLate?: number | null;
  /** Why the mark was wrong — mandatory, audited, never sent to commerce. */
  reason: string;
}

/**
 * Correct one mark on a submitted or confirmed register (spec 058 E.13). Needs
 * `attendance.correct` (head coach of the team, owner / admin) and a reason; audited; publishes
 * `attendance-corrected` superseding the mark's previous outcome. A draft is just edited.
 */
export const correctMark = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/attendance/:eventId/marks/:athleteId/correct",
    tags: ["safety-always"],
  },
  async (req: CorrectRequest): Promise<AttendanceSheetWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const s = await session(req.eventId).catch(() => {
        throw coded.notFound("attendance_session_not_found", "session not found");
      });
      // Read before the transaction: no settings call while a connection is held.
      const dflt = await attendanceDefaultStatus(a.tenantID, s.team.id);
      const acc = access(a, s);
      if (!acc.view) throw coded.notFound("attendance_session_not_found", "session not found");
      const obj = { type: "event", id: s.event.id, scopePath: s.scopePath, ownerIds: [s.team.id] };
      if (!allowedOn(a, "attendance.correct", obj))
        throw coded.permissionDenied(
          "attendance_only_head_coach_or_3",
          "only the head coach or a manager corrects attendance",
        );
      const reason = req.reason?.trim() ?? "";
      if (reason.length < 3 || reason.length > 280)
        throw coded.invalidArgument(
          "attendance_give_reason_for_correction",
          "give a reason for the correction (3–280 characters)",
        );
      checkMark(req, new Set([req.athleteId]));
      const billingPaused = await pausedAtAct(a);
      let previous = "";
      const { result, fresh } = await durable(a, "correctMark", req.idempotencyKey, async (em) => {
        const reg = await em.findOne(RegisterRow, { eventId: req.eventId as never });
        if (!reg || reg.state === "draft")
          throw coded.failedPrecondition(
            "attendance_only_submitted_register_is_corrected",
            "only a submitted register is corrected",
          );
        const mark = await em.findOne(MarkRow, {
          eventId: req.eventId as never,
          athleteId: req.athleteId as never,
        });
        if (!mark)
          throw coded.notFound(
            "attendance_no_mark_for_this_athlete",
            "no mark for this athlete on this register",
          );
        if (mark.status === req.status)
          throw coded.failedPrecondition(
            "attendance_mark_already_has_this_status",
            "the mark already has this status",
          );
        previous = mark.status;
        const now = new Date();
        mark.status = req.status;
        mark.minutesLate = req.status === "late" ? (req.minutesLate ?? null) : null;
        mark.updatedBy = a.userID as never;
        mark.updatedAt = now;
        // A correction is the newest observation: a queued mark replayed later loses to it.
        mark.observedAt = now;
        reg.version += 1;
        reg.updatedAt = now;
        await em.flush();
        await settleRegister(em, a, s, reg, "correction", billingPaused);
        return sheet(em, s, acc, dflt);
      });
      if (fresh) {
        await flushOutcomesSoon(a.tenantID);
        await recordAudit(a, a.tenantID, {
          action: "attendance_register.mark_corrected",
          scopePath: s.scopePath,
          target: {
            type: "attendance_register",
            id: s.event.id,
            label: s.event.title,
            eventId: s.event.id,
          },
          changes: [
            { field: "athleteId", after: req.athleteId, class: "public" },
            { field: "status", before: previous, after: req.status, class: "public" },
          ],
          reason,
          idempotencyKey: req.idempotencyKey,
        });
        await announce(
          recordChanged.publish(
            recordChange(a.tenantID, s.scopePath, "attendance", s.event.id, "update"),
          ),
        );
      }
      return result;
    }),
);

/**
 * An athlete's attendance rate over confirmed registers (present or late / every mark that
 * isn't excused), whole percent; null when none recorded. Staff under their grants.
 */
export const athleteAttendance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/attendance/athletes/:athleteId",
  },
  async (req: {
    athleteId: string;
    from?: Query<"from">;
  }): Promise<{
    athleteId: string;
    rate: number | null;
    counts: { present: number; late: number; absent: number; excused: number };
  }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      // The athlete must exist in the caller's tenant (people is tenant-scoped): another
      // tenant's or a malformed id answers not_found, never an empty rate.
      const found = await people
        .athleteSummaries({ ids: [req.athleteId] })
        .then((r) => r.athletes.length > 0)
        .catch(() => false);
      if (!found) throw coded.notFound("attendance_athlete_not_found", "athlete not found");
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const regs = await em.find(RegisterRow, {
          state: "confirmed",
          ...(req.from ? { updatedAt: { $gte: new Date(req.from) } } : {}),
        });
        const visible = regs.filter((r) =>
          allowedOn(a, "attendance.view", {
            type: "event",
            id: r.eventId,
            scopePath: r.scopePath,
            ownerIds: [r.teamId],
          }),
        );
        const marks = visible.length
          ? await em.find(MarkRow, {
              athleteId: req.athleteId as never,
              eventId: { $in: visible.map((r) => r.eventId) as never[] },
            })
          : [];
        const counts = { present: 0, late: 0, absent: 0, excused: 0 };
        for (const m of marks) counts[m.status as keyof typeof counts]++;
        const seen = counts.present + counts.late + counts.absent;
        return {
          athleteId: req.athleteId,
          rate: seen === 0 ? null : Math.round(((counts.present + counts.late) / seen) * 100),
          counts,
        };
      });
    }),
);

/** How many confirmed registers the streak looks back over (newest first). */
const STREAK_WINDOW = 200;

/**
 * `GET /attendance/me/streak` — the signed-in athlete's own training streak (FA-12d, ACA-702):
 * sessions attended (present or late) in a row up to the latest confirmed register, and the best
 * run in the last 200 registers; an excused session neither extends nor ends it. The athlete is
 * the caller's own record in the active academy (people's answer, never a request parameter);
 * `streak` is null when the caller has no athlete record here. Counts only, no other field.
 */
export const myTrainingStreak = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/attendance/me/streak" },
  async (): Promise<{ streak: { current: number; best: number } | null }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const { athleteId } = await people.relationships();
      if (!athleteId) return { streak: null };
      return withTenant(await getOrm(), a, async (em) => {
        const marks = await em.find(
          MarkRow,
          { athleteId: athleteId as never },
          { filters: { scope: false } },
        );
        if (!marks.length) return { streak: { current: 0, best: 0 } };
        const regs = await em.find(
          RegisterRow,
          { eventId: { $in: marks.map((m) => m.eventId) as never[] }, state: "confirmed" },
          { orderBy: { createdAt: "desc" }, limit: STREAK_WINDOW, filters: { scope: false } },
        );
        const byEvent = new Map(marks.map((m) => [m.eventId as string, m.status]));
        const statuses = regs.flatMap((r) => {
          const s = byEvent.get(r.eventId as string);
          return s === undefined ? [] : [s];
        });
        return { streak: trainingStreak(statuses) };
      });
    }),
);

// --- register review (Attendance › Registers) ------------------------------------------------------

export interface RegisterSummaryWire {
  eventId: string;
  /** draft | submitted | confirmed */
  state: string;
  marked: number;
  present: number;
  submittedAt: string | null;
  submittedBy: string | null;
  /** A draft sent back for correction (2.61) — the "Needs correction" badge. */
  rejectedAt: string | null;
  rejectReason: string | null;
}

/**
 * `GET /attendance/registers?eventIds=` — the saved state of these sessions' registers (BE-2,
 * 2026-09-30). The console asks scheduling for the sessions it may see, then this for their
 * registers; only registers on a node where the caller holds `attendance.view` (or coaches the
 * team) are answered — an unknown or out-of-reach id is simply absent (no register yet).
 */
export const registerSummaries = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/attendance/registers",
  },
  async (req: { eventIds: Query<string[]> }): Promise<{ registers: RegisterSummaryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("attendance", a.tenantID);
      const ids = [...new Set(req.eventIds ?? [])].slice(0, 200);
      for (const id of ids) fromPublicId("event", id);
      if (ids.length === 0) return { registers: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const regs = await em.find(
          RegisterRow,
          { eventId: { $in: ids as never[] } },
          { filters: { scope: false } },
        );
        const seen = regs.filter(
          (r) =>
            allowedOn(a, "attendance.view", {
              type: "event",
              id: r.eventId,
              scopePath: r.scopePath,
              ownerIds: [r.teamId],
            }) || can(a, "attendance.view", r.scopePath),
        );
        const marks = seen.length
          ? await em.find(
              MarkRow,
              { eventId: { $in: seen.map((r) => r.eventId) as never[] } },
              { filters: { scope: false } },
            )
          : [];
        return {
          registers: seen.map((r) => {
            const mine = marks.filter((m) => m.eventId === r.eventId);
            return {
              eventId: r.eventId,
              state: r.state,
              marked: mine.length,
              present: mine.filter((m) => m.status === "present" || m.status === "late").length,
              submittedAt: r.submittedAt ? new Date(r.submittedAt).toISOString() : null,
              submittedBy: (r.submittedBy as string | null) ?? null,
              rejectedAt: r.rejectedAt ? new Date(r.rejectedAt).toISOString() : null,
              rejectReason: r.rejectReason ?? null,
            };
          }),
        };
      });
    }),
);
