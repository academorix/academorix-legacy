import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  isStaffStatusWord,
  localDateOf,
  parseIsoDateTime,
  type StaffStatusWord,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { iam, scheduling } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "./audit-publish.function";
import {
  assertModuleOn,
  assertStatusOn,
  auditScopePath,
  readsAsStaff,
  selfCaller,
  statusViewerCaller,
  viewerCaller,
  type Caller,
} from "./authz.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  ClockEventRow,
  LeaveRequestRow,
  StatusRow,
  type StatusEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";
import {
  autoStatus,
  clockState,
  CLOCK_OPEN_MAX_MS,
  decideClear,
  effectiveStatus,
  SESSION_LEAD_MS,
  type ClearRefusal,
  type SessionWindow,
  type ShownStatus,
} from "./rules-status";
import {
  type MyStatusWire,
  type ReachableWire,
  type ShownStatusWire,
  type StatusListWire,
} from "../services/wire.service";

/*
 * Staff status (ACA-1837): a coach or staff member shows one of four status WORDS (on the pitch, in a
 * session, off today, at a tournament); it clears itself; and a status can optionally be worked out
 * from the schedule and the clock-in. Families and the front desk read the WORD only, never a place.
 * Server only so far: the screens wait for their board.
 *
 * Every endpoint needs the `workforce` module AND the `workforce.staffStatus` capability (both off
 * until an operator turns them on for an academy): `assertModuleOn` then `assertStatusOn`, after the
 * caller is authorised and before `idempotent()`. Tenant and caller come from AuthData only; a staff
 * member is never a request field, so nobody sets or clears another person's status.
 *
 *   GET  /workforce/status/mine            self    own word (while live), automatic choice, what is shown
 *   PUT  /workforce/status/mine            self    set the word: word, until? (see rules-status.ts)
 *   POST /workforce/status/mine/clear      self    clear the word now
 *   PUT  /workforce/status/mine/auto       self    choose to have a status worked out: autoFromSchedule
 *   GET  /workforce/status                 view    every staff member's shown status with its source and
 *                                                   clearing time (not narrowed to a venue: staff-level)
 *   GET  /workforce/status/reachable       status.view  who is reachable, the WORD only: staff and the front
 *                                                   desk see every staff member with a status; a family
 *                                                   member (guardian, adult athlete) only the coaches of the
 *                                                   teams their own children / they are on
 *
 * Auto-clear: a word is stored with the instant it clears (`clears_at`, always set): a session word at
 * the end of the session it follows, "off today" at the end of the academy's local day, a tournament
 * at the end given (a week at most) or the end of the day. Every read ignores a word past that
 * instant, and a cron (`status-sweep.ts`) removes it.
 *
 * Automatic status (the person's own choice, default off): a running session they coach is "in a
 * session", turned into "on the pitch" by a clock-in at the venue for a training or a match; approved
 * leave today is "off today" (the word only, never the kind of leave). Worked out on each read from
 * scheduling's staff session windows, the clock events and the leave; nothing computed is stored. A
 * word the person set wins while it is live.
 *
 * What is never read or returned: a venue, a pitch, a session id, a shift, a coordinate, a leave kind
 * or reason. Scheduling's `staffSessionWindows` answers times and a kind only.
 */

const MINUTE = 60_000;
/** The most people one read works out (the rest is reported as `truncated`). */
const READ_CAP = 500;
/** Scheduling answers for at most this many people at once. */
const SCHEDULE_CHUNK = 200;

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** A user id as the entity layer types it, checked to be a `usr_…` id. */
const userRef = (id: string) => toPublicId("user", fromPublicId("user", id));

const REFUSALS: Record<ClearRefusal, () => Error> = {
  needs_end: () =>
    coded.failedPrecondition(
      "workforce_status_needs_end",
      "No session is running or about to start: say when this status ends (until)",
    ),
  end_invalid: () =>
    coded.invalidArgument(
      "workforce_status_end_invalid",
      "until must be in the future, within 12 hours for a session word and within 7 days for a tournament",
    ),
  ends_by_itself: () =>
    coded.invalidArgument(
      "workforce_status_word_ends_by_itself",
      "off_today ends with the day; it takes no end of its own",
    ),
};

// --- what a row shows --------------------------------------------------------------------------------

/** The person's own word while it is live (set, and not past its clearing instant). */
function liveWord(
  r: Pick<StatusEntity, "word" | "clearsAt" | "setAt">,
  now: Date,
): { word: StaffStatusWord; setAt: Date; clearsAt: Date } | null {
  if (!isStaffStatusWord(r.word) || !r.clearsAt || !r.setAt) return null;
  return r.clearsAt.getTime() > now.getTime()
    ? { word: r.word, setAt: r.setAt, clearsAt: r.clearsAt }
    : null;
}

const chunks = <T>(list: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/**
 * The status worked out for `staffIds` (people who chose it): their running sessions (scheduling), last
 * clock event (16 hours back) and approved leave today. Scheduling not answering means no automatic
 * words at all (a person's own word still shows): a status is never guessed without the schedule.
 */
async function autoStatuses(
  a: Caller,
  staffIds: readonly string[],
  now: Date,
): Promise<Map<string, ShownStatus>> {
  const out = new Map<string, ShownStatus>();
  if (!staffIds.length) return out;
  const byStaff = new Map<string, SessionWindow[]>();
  let timeZone = "";
  try {
    for (const part of chunks(staffIds, SCHEDULE_CHUNK)) {
      const r = await scheduling.staffSessionWindows({
        userIds: part,
        from: now.toISOString(),
        to: new Date(now.getTime() + MINUTE).toISOString(),
      });
      timeZone = r.timeZone;
      for (const w of r.windows) {
        const list = byStaff.get(w.userId) ?? [];
        list.push({ startsAt: new Date(w.startsAt), endsAt: new Date(w.endsAt), kind: w.kind });
        byStaff.set(w.userId, list);
      }
    }
  } catch {
    return out;
  }
  const today = localDateOf(now, timeZone);
  const refs = staffIds.map(userRef);
  const { last, onLeave } = await withTenant(await getOrm(), a, async (em: Em) => {
    const events = await em.find(
      ClockEventRow,
      {
        staffId: { $in: refs },
        at: { $gte: new Date(now.getTime() - CLOCK_OPEN_MAX_MS), $lte: now },
      },
      { orderBy: [{ at: "desc" }, { id: "desc" }] },
    );
    const lastBy = new Map<string, { kind: string; at: Date; atVenue: boolean | null }>();
    for (const e of events)
      if (e.staffId && !lastBy.has(e.staffId))
        lastBy.set(e.staffId, { kind: e.kind, at: e.at, atVenue: e.atVenue ?? null });
    const leave = await em.find(LeaveRequestRow, {
      staffId: { $in: refs },
      state: "approved",
      fromDate: { $lte: today },
      toDate: { $gte: today },
    });
    return {
      last: lastBy,
      onLeave: new Set(leave.flatMap((l) => (l.staffId ? [l.staffId] : []))),
    };
  });
  for (const id of staffIds) {
    const shown = autoStatus({
      now,
      timeZone,
      sessions: byStaff.get(id) ?? [],
      clock: clockState(last.get(id) ?? null, now),
      onLeaveToday: onLeave.has(id),
    });
    if (shown) out.set(id, shown);
  }
  return out;
}

/**
 * What each of `rows` shows at `now`. With `onlyStaff` the rows of people who no longer hold a staff
 * role are dropped (iam answers; a status never outlives the role). A live word of the person's own
 * wins; otherwise the automatic one, for people who chose it.
 */
async function shownFor(
  a: Caller,
  rows: readonly StatusEntity[],
  now: Date,
  onlyStaff: boolean,
): Promise<Map<string, ShownStatus>> {
  const out = new Map<string, ShownStatus>();
  if (!rows.length) return out;
  let kept = rows;
  if (onlyStaff) {
    const active = new Set(
      (await iam.activeStaff({ userIds: rows.map((r) => r.staffId) })).userIds,
    );
    kept = rows.filter((r) => active.has(r.staffId));
  }
  const auto = await autoStatuses(
    a,
    kept.filter((r) => r.autoFromSchedule && !liveWord(r, now)).map((r) => r.staffId),
    now,
  );
  for (const r of kept) {
    const shown = effectiveStatus({
      manual: liveWord(r, now),
      auto: auto.get(r.staffId) ?? null,
      now,
    });
    if (shown) out.set(r.staffId, shown);
  }
  return out;
}

const shownWire = (s: ShownStatus): ShownStatusWire => ({
  word: s.word,
  source: s.source,
  clearsAt: s.clearsAt.toISOString(),
});

/** The rows that can show something now: a live word, or a person who chose automatic status. */
async function candidateRows(
  a: Caller,
  only: readonly string[] | null,
  now: Date,
): Promise<{ rows: StatusEntity[]; truncated: boolean }> {
  if (only && !only.length) return { rows: [], truncated: false };
  const found = await withTenant(await getOrm(), a, (em: Em) =>
    em.find(
      StatusRow,
      {
        ...(only ? { staffId: { $in: only.map(userRef) } } : {}),
        $or: [{ word: { $ne: null }, clearsAt: { $gt: now } }, { autoFromSchedule: true }],
      },
      { orderBy: { updatedAt: "desc" }, limit: READ_CAP + 1 },
    ),
  );
  return { rows: found.slice(0, READ_CAP), truncated: found.length > READ_CAP };
}

/** The caller's own view: their word while live, their automatic choice and what is shown for them. */
async function myView(a: Caller, staffId: string, now: Date): Promise<MyStatusWire> {
  const row = await withTenant(await getOrm(), a, (em: Em) =>
    em.findOne(StatusRow, { staffId: userRef(staffId) }),
  );
  if (!row) return { manual: null, autoFromSchedule: false, shown: null };
  const live = liveWord(row, now);
  const shown = (await shownFor(a, [row], now, false)).get(staffId) ?? null;
  return {
    manual: live
      ? {
          word: live.word,
          setAt: live.setAt.toISOString(),
          clearsAt: live.clearsAt.toISOString(),
        }
      : null,
    autoFromSchedule: row.autoFromSchedule,
    shown: shown ? shownWire(shown) : null,
  };
}

// --- the person's own status ---------------------------------------------------------------------------

export const myStatus = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/status/mine" },
  async (): Promise<MyStatusWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      await assertStatusOn(a);
      return myView(a, staffId, new Date());
    }),
);

interface SetStatusRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** on_the_pitch | in_a_session | off_today | at_a_tournament */
  word: string;
  /**
   * When it ends (ISO). A session word follows the session running now (or starting within the hour)
   * when this is left out; a tournament ends with the day; "off today" takes none.
   */
  until?: string;
}

export const setMyStatus = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/workforce/status/mine" },
  async (req: SetStatusRequest): Promise<MyStatusWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      await assertStatusOn(a);
      if (!isStaffStatusWord(req.word))
        throw coded.invalidArgument(
          "workforce_status_invalid_word",
          "word is on_the_pitch, in_a_session, off_today or at_a_tournament",
        );
      const word = req.word;
      const until =
        req.until === undefined || req.until === null
          ? null
          : new Date(parseIsoDateTime(req.until, "until"));
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "status-set",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const schedule = await scheduling.staffSessionWindows({
            userIds: [staffId],
            from: now.toISOString(),
            to: new Date(now.getTime() + SESSION_LEAD_MS + MINUTE).toISOString(),
          });
          const decision = decideClear({
            word,
            now,
            until,
            sessions: schedule.windows
              .filter((w) => w.userId === staffId)
              .map((w) => ({
                startsAt: new Date(w.startsAt),
                endsAt: new Date(w.endsAt),
                kind: w.kind,
              })),
            timeZone: schedule.timeZone,
          });
          if (!decision.ok) throw REFUSALS[decision.why]();
          const id = await withTenant(await getOrm(), a, async (em: Em) => {
            const rows = await em.execute<{ id: string }[]>(
              `INSERT INTO workforce_staff_status
                 (id, tenant_id, staff_id, word, set_at, clears_at, auto_from_schedule, created_at, updated_at, version)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?::timestamptz, ?::timestamptz, false, ?::timestamptz, ?::timestamptz, 1)
               ON CONFLICT (tenant_id, staff_id) DO UPDATE
                 SET word = EXCLUDED.word, set_at = EXCLUDED.set_at, clears_at = EXCLUDED.clears_at,
                     updated_at = EXCLUDED.updated_at, version = workforce_staff_status.version + 1
               RETURNING id`,
              [
                fromPublicId("workforceStatus", newPublicId("workforceStatus")),
                fromPublicId("tenant", a.tenantID),
                fromPublicId("user", staffId),
                word,
                now.toISOString(),
                decision.clearsAt.toISOString(),
                now.toISOString(),
                now.toISOString(),
              ],
            );
            return rows[0]?.id ?? null;
          });
          if (id)
            await recordAudit(a, a.tenantID, {
              action: "workforce_status.set",
              scopePath: auditScopePath(a),
              target: { type: "workforce_status", id: toPublicId("workforceStatus", id) },
              changes: [
                { field: "staffId", after: staffId, class: "internal" },
                { field: "word", after: word, class: "internal" },
                { field: "source", after: "manual", class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return myView(a, staffId, now);
        },
      );
    }),
);

interface ClearStatusRequest {
  idempotencyKey: Header<"Idempotency-Key">;
}

export const clearMyStatus = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/workforce/status/mine/clear",
  },
  async (req: ClearStatusRequest): Promise<MyStatusWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      await assertStatusOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "status-clear",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const id = await withTenant(await getOrm(), a, async (em: Em) => {
            const rows = await em.execute<{ id: string }[]>(
              `UPDATE workforce_staff_status
                  SET word = NULL, set_at = NULL, clears_at = NULL,
                      updated_at = ?::timestamptz, version = version + 1
                WHERE tenant_id = ?::uuid AND staff_id = ?::uuid AND word IS NOT NULL
            RETURNING id`,
              [
                now.toISOString(),
                fromPublicId("tenant", a.tenantID),
                fromPublicId("user", staffId),
              ],
            );
            return rows[0]?.id ?? null;
          });
          if (id)
            await recordAudit(a, a.tenantID, {
              action: "workforce_status.cleared",
              scopePath: auditScopePath(a),
              target: { type: "workforce_status", id: toPublicId("workforceStatus", id) },
              changes: [{ field: "staffId", after: staffId, class: "internal" }],
              idempotencyKey: req.idempotencyKey,
            });
          return myView(a, staffId, now);
        },
      );
    }),
);

interface AutoStatusRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Work a status out from the schedule and the clock-in (default off). */
  autoFromSchedule: boolean;
}

export const setMyAutoStatus = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/workforce/status/mine/auto" },
  async (req: AutoStatusRequest): Promise<MyStatusWire> =>
    guard(async () => {
      const { a, staffId } = selfCaller();
      await assertModuleOn(a);
      await assertStatusOn(a);
      if (typeof req.autoFromSchedule !== "boolean")
        throw coded.invalidArgument(
          "workforce_invalid_argument",
          "autoFromSchedule must be true or false",
        );
      const wanted = req.autoFromSchedule;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "status-auto",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const { id, changed } = await withTenant(await getOrm(), a, async (em: Em) => {
            const before = await em.execute<{ auto_from_schedule: boolean }[]>(
              `SELECT auto_from_schedule FROM workforce_staff_status
                WHERE tenant_id = ?::uuid AND staff_id = ?::uuid`,
              [fromPublicId("tenant", a.tenantID), fromPublicId("user", staffId)],
            );
            const rows = await em.execute<{ id: string }[]>(
              `INSERT INTO workforce_staff_status
                 (id, tenant_id, staff_id, auto_from_schedule, created_at, updated_at, version)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?::timestamptz, ?::timestamptz, 1)
               ON CONFLICT (tenant_id, staff_id) DO UPDATE
                 SET auto_from_schedule = EXCLUDED.auto_from_schedule,
                     updated_at = EXCLUDED.updated_at, version = workforce_staff_status.version + 1
               RETURNING id`,
              [
                fromPublicId("workforceStatus", newPublicId("workforceStatus")),
                fromPublicId("tenant", a.tenantID),
                fromPublicId("user", staffId),
                wanted,
                now.toISOString(),
                now.toISOString(),
              ],
            );
            return {
              id: rows[0]?.id ?? null,
              changed: (before[0]?.auto_from_schedule ?? false) !== wanted,
            };
          });
          if (id && changed)
            await recordAudit(a, a.tenantID, {
              action: "workforce_status.auto_changed",
              scopePath: auditScopePath(a),
              target: { type: "workforce_status", id: toPublicId("workforceStatus", id) },
              changes: [
                { field: "staffId", after: staffId, class: "internal" },
                { field: "autoFromSchedule", after: wanted, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return myView(a, staffId, now);
        },
      );
    }),
);

// --- reading other people's status ---------------------------------------------------------------------

/**
 * Every staff member's shown status with its source and clearing time, for `workforce.view` holders.
 * Staff-level: a branch manager's venue reach does not narrow it (a status holds no venue).
 */
export const listStatus = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/status" },
  async (): Promise<StatusListWire> =>
    guard(async () => {
      const a = viewerCaller();
      await assertModuleOn(a);
      await assertStatusOn(a);
      const now = new Date();
      const { rows, truncated } = await candidateRows(a, null, now);
      const shown = await shownFor(a, rows, now, true);
      return {
        staff: [...shown]
          .map(([staffId, s]) => ({ staffId, ...shownWire(s) }))
          .sort((x, y) => x.staffId.localeCompare(y.staffId)),
        asOf: now.toISOString(),
        truncated,
      };
    }),
);

/**
 * Who is reachable: the status WORD of each staff member who has one, nothing else. Staff and the
 * front desk see every staff member; a family member sees only the coaches of the teams their own
 * children (or they themselves) are on, resolved by scheduling from the caller's own person links.
 * The person and the word: no source, no time, no place.
 */
export const reachable = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/workforce/status/reachable" },
  async (): Promise<ReachableWire> =>
    guard(async () => {
      const a = statusViewerCaller();
      await assertModuleOn(a);
      await assertStatusOn(a);
      const now = new Date();
      const only = readsAsStaff(a) ? null : (await scheduling.familyCoaches()).userIds;
      const { rows, truncated } = await candidateRows(a, only, now);
      const shown = await shownFor(a, rows, now, true);
      return {
        staff: [...shown.entries()]
          .map(([staffId, s]) => ({ staffId, word: s.word }))
          .sort((x, y) => x.staffId.localeCompare(y.staffId)),
        asOf: now.toISOString(),
        truncated,
      };
    }),
);
