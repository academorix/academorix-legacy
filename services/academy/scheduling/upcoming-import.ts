import {
  UPCOMING_EXTERNAL_ID_PREFIX,
  detectConflicts,
  formatWhen,
  validateUpcomingSessionImport,
  type ScheduleSlot,
  type UpcomingClash,
  type UpcomingClashFinder,
  type UpcomingSessionReport,
  type UpcomingSessionRow,
  type UpcomingSlot,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { isOwnerOrAdmin, isOwnerOrAdminOn } from "../../lib/relations";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { EventRow } from "./entities";
import { loadCalendar, loadEngine, venueLabel, type EngineContext } from "./model";
import { getOrm } from "./orm";
import { addEvent, horizonEnd, lockCalendar } from "./sessions";

/*
 * `POST /schedule/sessions/upcoming` (ACA-686, MS-1c) — load a migrating academy's FUTURE sessions.
 *
 * The sibling of the history import (`history-import.ts`) with the opposite time rule. The regular
 * `POST /schedule/sessions` is the one-by-one door; this is the owner's one-off bulk door for the
 * timetable of the old system:
 *   - the caller is an owner or admin and holds `events.manage` on every team in the file;
 *   - every session must start at least five minutes from now and no later than the calendar
 *     horizon the regular create path plans to (`horizonEnd`); at most 1000 rows, 1 MB, CSV or JSON
 *     rows with the history file's keys; `status` is only `scheduled`;
 *   - `external_id` (the id in the old system) makes a re-run safe, stored as
 *     `upcoming:<external_id>` so it never meets a history import's ids; a session already loaded
 *     is reported as `exists` and left as it is;
 *   - a `location` that is a space's id or exact name books that space; a row that double-books the
 *     space, a coach or its own team (against what is on the calendar and against the file's other
 *     rows) is invalid on `start` and never created. The engine's own checks decide it
 *     (`detectConflicts`), the same ones `POST /schedule/sessions` uses;
 *   - dry run = the per-row report, nothing written;
 *   - each session is made with `addEvent`, so the team's roster gets pending RSVPs and the normal
 *     reminders chase them;
 *   - SILENT: nothing is published on `session-changed` (family and coach notices, calendar sync,
 *     reports, commerce) and no trial event goes out: the families already know the timetable from
 *     the old system. The first notice a family gets is the normal reminder from the RSVP chase.
 *     (A `notify` option is not built.) The only signal is the ids-only live record change, so open
 *     tables refresh;
 *   - the whole commit is one transaction under the calendar lock; audited once as an import (ids
 *     and counts only).
 */

const MAX_BYTES = 1_000_000;
const LIVE_PUBLISH_CAP = 100;

export type UpcomingJsonRowWire = Record<string, string | number | null>;

interface ImportUpcomingSessionsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** CSV text (header row: external_id, team, kind, title, start, duration_minutes, location, status). */
  csv?: string;
  /** The same fields as JSON rows. Send CSV or rows, not both. */
  rows?: UpcomingJsonRowWire[];
  dryRun: boolean;
}

export interface UpcomingSessionRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
  /** Already loaded by an earlier run (skipped). */
  exists: boolean;
  /** `resource`, `coach` or `team` when the row is invalid because it double-books. */
  clash: "resource" | "coach" | "team" | null;
}

export interface UpcomingSessionResultWire {
  dryRun: boolean;
  total: number;
  /** Rows a commit creates (or created). */
  valid: number;
  /** Rows already loaded. */
  existing: number;
  invalid: number;
  /** Invalid rows that double-book (also counted in `invalid`). */
  clashes: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: UpcomingSessionRowWire[];
  /** Public session ids a commit created (empty on a dry run). */
  created: string[];
}

function wireOf(report: UpcomingSessionReport) {
  return {
    total: report.total,
    valid: report.valid,
    existing: report.existing,
    invalid: report.invalid,
    clashes: report.clashes,
    fileErrors: [...report.fileErrors],
    ignoredColumns: [...report.ignoredColumns],
    rows: report.rows.map((r): UpcomingSessionRowWire => ({
      line: r.line,
      raw: r.raw as Record<string, string>,
      errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
      exists: r.exists,
      clash: r.clash,
    })),
  };
}

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) =>
  a.start < b.end && b.start < a.end;

/**
 * The clash question for one row, answered by the scheduling engine: `detectConflicts` against
 * every live session, facility booking and block of the academy plus the file's earlier rows. Only
 * the blocking space and coach clashes count (a ratio or term-break finding is not an import
 * error), plus a team's own overlap, which the engine does not look at.
 */
function clashFinder(eng: EngineContext): UpcomingClashFinder {
  const tz = eng.calendar.timeZone;
  const asSlot = (s: UpcomingSlot, title: string): ScheduleSlot => ({
    id: s.id,
    title,
    teamId: s.teamId as ScheduleSlot["teamId"],
    start: s.start,
    end: s.end,
    resourceIds: s.resourceIds as ScheduleSlot["resourceIds"],
    coachStaffIds: s.coachStaffIds as ScheduleSlot["coachStaffIds"],
    status: "scheduled",
  });
  return (slot, earlier): readonly UpcomingClash[] => {
    const fileSlots = earlier.map((e) => asSlot(e, "another session in this file"));
    const pool = [...eng.ctx.slots, ...fileSlots];
    const out: UpcomingClash[] = [];
    for (const c of detectConflicts(asSlot(slot, "this session"), { ...eng.ctx, slots: pool })) {
      if (c.severity !== "block") continue;
      if (c.kind === "venue_double_booked" || c.kind === "capacity")
        out.push({ kind: "resource", message: c.message });
      else if (c.kind === "coach_double_booked") out.push({ kind: "coach", message: c.message });
    }
    const mine = pool.find(
      (o) => o.teamId === slot.teamId && o.status !== "cancelled" && overlaps(o, slot),
    );
    if (mine)
      out.push({
        kind: "team",
        message: `${eng.teams.get(slot.teamId)?.name ?? "The team"} already has ${mine.title} at ${formatWhen(mine.start, tz)}`,
      });
    return out;
  };
}

/**
 * Everything one validation needs, read inside the caller's `withTenant` transaction: the
 * academy's teams the caller manages, spaces, calendar horizon, ids already loaded and the engine.
 */
async function validateFile(
  em: EntityManager,
  a: ReturnType<typeof tenantCaller>,
  req: Pick<ImportUpcomingSessionsRequest, "csv" | "rows">,
  now: Date,
) {
  const horizon = horizonEnd({ calendar: await loadCalendar(a.tenantID) }, now);
  const eng = await loadEngine(em, a.tenantID, now, horizon, { now });
  const teams = [...eng.teams.values()].filter(
    (t) =>
      t.status === "active" &&
      can(a, "events.manage", t.scopePath) &&
      isOwnerOrAdminOn(a, t.scopePath),
  );
  if (!teams.length)
    throw coded.permissionDenied(
      "scheduling_upcoming_team_permission_missing",
      "missing permission events.manage on a team",
    );
  const existing = (
    await em.find(
      EventRow,
      { externalId: { $like: `${UPCOMING_EXTERNAL_ID_PREFIX}%` } },
      { filters: { scope: false } },
    )
  ).map((e) => (e.externalId as string).slice(UPCOMING_EXTERNAL_ID_PREFIX.length));
  const report = validateUpcomingSessionImport(
    { csv: req.csv, rows: req.rows },
    {
      teams: teams.map((t) => ({ id: t.id as string, name: t.name })),
      resources: eng.resources
        .filter((r) => r.kind !== "coach")
        .map((r) => ({ id: r.id as string, name: r.name })),
      timeZone: eng.calendar.timeZone,
      now: now.toISOString(),
      horizonEnd: horizon.toISOString(),
      existing: new Set(existing),
      findClashes: clashFinder(eng),
    },
  );
  return { report, eng, teamById: new Map(teams.map((t) => [t.id as string, t])) };
}

export const importUpcomingSessions = api(
  { expose: true, auth: true, method: "POST", path: "/schedule/sessions/upcoming" },
  async (req: ImportUpcomingSessionsRequest): Promise<UpcomingSessionResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isOwnerOrAdmin(a))
        throw coded.permissionDenied(
          "scheduling_upcoming_owner_or_admin_only",
          "only an academy owner or admin can load upcoming sessions",
        );
      if ((req.csv?.length ?? 0) > MAX_BYTES)
        throw coded.invalidArgument(
          "scheduling_upcoming_file_too_large",
          "the file is too large (1 MB max)",
        );
      const run = async (): Promise<UpcomingSessionResultWire> => {
        const orm = await getOrm();
        const now = new Date();
        if (req.dryRun) {
          const { report } = await withTenant(orm, a, (em) => validateFile(em, a, req, now));
          return { ...wireOf(report), dryRun: true, created: [] };
        }
        // One transaction under the calendar lock: the clash check and the writes see the same
        // calendar, so two imports (or an import and a new session) can't both take a slot.
        const done = await withTenant(orm, a, async (em) => {
          await lockCalendar(em, a.tenantID);
          const { report, eng, teamById } = await validateFile(em, a, req, now);
          const wire = wireOf(report);
          if (report.fileErrors.length)
            throw coded.failedPrecondition(
              "scheduling_upcoming_file_invalid",
              report.fileErrors[0]!,
            );
          if (report.invalid)
            throw coded.failedPrecondition(
              "scheduling_upcoming_rows_invalid",
              `${report.invalid} row${report.invalid > 1 ? "s have" : " has"} errors — fix them (a dry run lists them) and send the file again`,
            );
          const todo = report.rows.flatMap((r) => (r.row && !r.exists ? [r.row] : []));
          const out: { id: string; scopePath: string; row: UpcomingSessionRow }[] = [];
          for (const r of todo) {
            const e = await addEvent(em, a.tenantID, {
              team: teamById.get(r.teamId)!,
              kind: r.kind,
              title: r.title,
              start: new Date(r.startsAt),
              end: new Date(r.endsAt),
              resourceIds: r.resourceIds,
              coachStaffIds: [],
              seriesId: null,
              key: null,
              venue: r.resourceIds.length
                ? venueLabel(r.resourceIds, eng.resources, r.venue)
                : r.venue || "To be confirmed",
            });
            // `importedAt` stays null on purpose: it marks a session loaded AS HISTORY, and the attendance
            // history import writes registers into those only. An upcoming session is a normal one.
            e.externalId = `${UPCOMING_EXTERNAL_ID_PREFIX}${r.externalId}`;
            out.push({ id: e.id as string, scopePath: e.scopePath, row: r });
          }
          await em.flush();
          return { wire, created: out, existing: report.existing, total: report.total };
        });
        const { created } = done;
        // Ids only, so open tables refresh. Deliberately NOT `session-changed` (see the header).
        for (const c of created.slice(0, LIVE_PUBLISH_CAP))
          await announce(
            recordChanged.publish(recordChange(a.tenantID, c.scopePath, "event", c.id, "create")),
          );
        if (created.length)
          await recordAudit(a, a.tenantID, {
            action: "scheduling_session.upcoming_imported",
            scopePath: created[0]!.scopePath,
            target: {
              type: "session",
              id: created[0]!.id,
              label: `${created.length} upcoming sessions imported`,
            },
            changes: [
              { field: "source", after: "upcoming_import", class: "public" },
              { field: "created", after: created.length, class: "public" },
              { field: "skippedExisting", after: done.existing, class: "public" },
              // Who and when are the event's actor and time; no name or row value is kept.
              { field: "format", after: req.csv !== undefined ? "csv" : "json", class: "public" },
              { field: "rows", after: done.total, class: "public" },
            ],
            reason: "Upcoming sessions import",
            idempotencyKey: req.idempotencyKey,
          });
        return { ...done.wire, dryRun: false, created: created.map((c) => c.id) };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "importUpcomingSessions",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);
