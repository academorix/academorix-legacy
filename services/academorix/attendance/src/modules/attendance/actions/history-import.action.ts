import {
  attendanceHistoryAthleteRefs,
  attendanceHistoryExternalIds,
  formatDisplayId,
  parseDisplayId,
  validateAttendanceHistoryImport,
  type AttendanceHistoryReport,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { activity, config, scheduling } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { assertRealDataImportAllowed, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";
import { announce, recordChange } from "#lib/realtime/changes";
import { isOwnerOrAdmin, isOwnerOrAdminOn } from "#lib/relations";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  ImportBatchRow,
  MarkRow,
  RegisterRow,
  type Register as RegisterEntity,
} from "../../../database/entities/entities";
import { attendanceHistoryImported } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { gate } from "./gate";

/*
 * `POST /attendance/history` (backlog J2) — the attendance marks of sessions the history import
 * (scheduling `POST /schedule/sessions/history`) loaded, keyed by the session's external id and
 * the athlete. Owner-only like the sessions import (`events.manage` on the session's team).
 *
 * History is written straight to a CONFIRMED register (locked, like a coach's submit that was
 * confirmed) and every mark is born already "recorded" (`recorded_status` = its status,
 * revision 0). That is what makes it silent:
 *   - no `attendance-submitted`  -> no "marked absent" notice to a family, no absence-streak
 *                                    detection at import time;
 *   - no `attendance-recorded`   -> commerce consumes no entitlement and charges nothing.
 * A register's `created_at` is the session's start, so a later live register's absence streak
 * counts the imported history in order. Only imported sessions answer to this endpoint.
 * Athletes are named by their public id or display id (ATH-000123, as the athlete export
 * carries) and must be on the session's team roster. A re-run is safe: a mark already there with the same
 * status is reported as `exists`; a different status is an error (corrections go through the
 * register). Dry run, row limit (5000), audited once as an import (ids and counts only).
 */

const MAX_BYTES = 1_500_000;
const LIVE_PUBLISH_CAP = 100;
const PUBLISH_BATCH = 100;
type HistoryStatus = "present" | "late" | "absent" | "excused";

export type AttendanceJsonRowWire = Record<string, string | number | null>;

interface ImportAttendanceHistoryRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** CSV text (header row: external_id, athlete, status, note). */
  csv?: string;
  /** The same fields as JSON rows. Send CSV or rows, not both. */
  rows?: AttendanceJsonRowWire[];
  dryRun: boolean;
}

export interface AttendanceHistoryRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
  exists: boolean;
}

export interface AttendanceHistoryResultWire {
  dryRun: boolean;
  total: number;
  /** Marks a commit writes (or wrote). */
  valid: number;
  existing: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: AttendanceHistoryRowWire[];
  /** Registers a commit created or added marks to (public session ids; empty on a dry run). */
  sessions: string[];
  /** Marks written (0 on a dry run). */
  written: number;
  /** The run's record, for undoing it (`imb_…`); null on a dry run or when nothing was written. */
  batchId: string | null;
}

function wireOf(report: AttendanceHistoryReport) {
  return {
    total: report.total,
    valid: report.valid,
    existing: report.existing,
    invalid: report.invalid,
    fileErrors: [...report.fileErrors],
    ignoredColumns: [...report.ignoredColumns],
    rows: report.rows.map((r) => ({
      line: r.line,
      raw: r.raw as Record<string, string>,
      errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
      exists: r.exists,
    })),
  };
}

function isPublicAthlete(ref: string): boolean {
  try {
    fromPublicId("athlete", ref);
    return true;
  } catch {
    return false;
  }
}

export const importAttendanceHistory = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/attendance/history" },
  async (req: ImportAttendanceHistoryRequest): Promise<AttendanceHistoryResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-3137: no real academy or child data while on interim EU hosting (fail closed).
      await assertRealDataImportAllowed(() =>
        config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG }),
      );
      await gate.requireModule("attendance", a.tenantID);
      if (!isOwnerOrAdmin(a))
        throw coded.permissionDenied(
          "attendance_history_owner_or_admin_only",
          "only an academy owner or admin can load attendance history",
        );
      if ((req.csv?.length ?? 0) > MAX_BYTES)
        throw coded.invalidArgument(
          "attendance_history_file_too_large",
          "the file is too large (1.5 MB max)",
        );
      const run = async (): Promise<AttendanceHistoryResultWire> => {
        const orm = await getOrm();
        const source = { csv: req.csv, rows: req.rows };
        const now = new Date();

        // Sessions: only imported ones, only where the caller may manage the team's events.
        const found = await scheduling.importedSessions({
          externalIds: attendanceHistoryExternalIds(source),
        });
        const sessions = found.sessions.filter(
          (s) => can(a, "events.manage", s.scopePath) && isOwnerOrAdminOn(a, s.scopePath),
        );
        const sessionByExternal = new Map(sessions.map((s) => [s.externalId, s]));

        // Athletes: a public id is taken as it is (the session's roster check vouches for it); a
        // display id is looked up in the academy.
        const refs = attendanceHistoryAthleteRefs(source);
        const athletes = new Map<string, string>(refs.filter(isPublicAthlete).map((r) => [r, r]));
        const displayRefs = new Map<string, string>();
        for (const r of refs) {
          const p = parseDisplayId(r);
          if (p?.type === "athlete") displayRefs.set(r, formatDisplayId("athlete", p.seq));
        }
        const normalised = [...new Set(displayRefs.values())];
        const publicOf = new Map<string, string>();
        for (let i = 0; i < normalised.length; i += 1000)
          for (const r of (
            await activity.lookupRecordRefs({ displayIds: normalised.slice(i, i + 1000) })
          ).refs)
            publicOf.set(r.displayId, r.publicId);
        for (const [ref, display] of displayRefs) {
          const id = publicOf.get(display);
          if (id) athletes.set(ref, id);
        }

        // What is there already: marks (re-runs) and registers a coach started (blocked).
        const eventIds = sessions.map((s) => s.eventId);
        const { existing, blocked } = await withTenant(orm, a, async (em) => {
          if (!eventIds.length)
            return { existing: new Map<string, string>(), blocked: new Set<string>() };
          const regs = await em.find(
            RegisterRow,
            { eventId: { $in: eventIds as never[] } },
            { filters: { scope: false } },
          );
          const marks = await em.find(
            MarkRow,
            { eventId: { $in: eventIds as never[] } },
            { filters: { scope: false } },
          );
          return {
            existing: new Map(marks.map((m) => [`${m.eventId}:${m.athleteId}`, m.status])),
            blocked: new Set(
              regs.filter((r) => r.state !== "confirmed").map((r) => r.eventId as string),
            ),
          };
        });

        const report = validateAttendanceHistoryImport(source, {
          sessions: new Map(
            [...sessionByExternal].map(([k, s]) => [
              k,
              { eventId: s.eventId, status: s.status, athleteIds: s.athleteIds },
            ]),
          ),
          athletes,
          existing,
          blockedEvents: blocked,
        });
        const wire = wireOf(report);
        if (req.dryRun) return { ...wire, dryRun: true, sessions: [], written: 0, batchId: null };
        if (report.fileErrors.length)
          throw coded.failedPrecondition("attendance_history_file_invalid", report.fileErrors[0]!);
        if (report.invalid)
          throw coded.failedPrecondition(
            "attendance_history_rows_invalid",
            `${report.invalid} row${report.invalid > 1 ? "s have" : " has"} errors — fix them (a dry run lists them) and send the file again`,
          );
        const todo = report.rows.flatMap((r) => (r.row && !r.exists ? [r.row] : []));
        if (!todo.length)
          return { ...wire, dryRun: false, sessions: [], written: 0, batchId: null };

        const byEvent = new Map(sessions.map((s) => [s.eventId, s]));
        const touched = await withTenant(orm, a, async (em) => {
          await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
            `attendance:${a.tenantID}:history`,
          ]);
          const out = new Set<string>();
          // What THIS run created (never a mark that was already there), so it can be undone (history-undo.ts).
          const createdMarks: string[] = [];
          const createdRegisters: string[] = [];
          const marksByEvent = new Map<string, { athleteId: string; status: HistoryStatus }[]>();
          const registers = new Map<string, RegisterEntity | null>();
          let written = 0;
          for (const r of todo) {
            const s = byEvent.get(r.eventId)!;
            const scopeId = toPublicId("scope", fromPublicId("team", s.teamId)) as never;
            let reg = registers.has(r.eventId)
              ? registers.get(r.eventId)
              : await em.findOne(
                  RegisterRow,
                  { eventId: r.eventId as never },
                  { filters: { scope: false } },
                );
            if (reg && reg.state !== "confirmed") continue; // started meanwhile: leave it
            if (!reg) {
              createdRegisters.push(r.eventId);
              reg = em.create(RegisterRow, {
                eventId: r.eventId as never,
                tenantId: a.tenantID as never,
                scopeId,
                scopePath: s.scopePath,
                teamId: s.teamId as never,
                state: "confirmed",
                submittedBy: a.userID as never,
                submittedAt: new Date(s.endsAt),
                confirmedBy: a.userID as never,
                confirmedAt: new Date(s.endsAt),
                version: 1,
                // The session's start: a later live register's streak counts history in order.
                createdAt: new Date(s.startsAt),
                updatedAt: now,
              });
            }
            registers.set(r.eventId, reg);
            const there = await em.findOne(
              MarkRow,
              { eventId: r.eventId as never, athleteId: r.athleteId as never },
              { filters: { scope: false } },
            );
            if (there) continue;
            em.create(MarkRow, {
              eventId: r.eventId as never,
              athleteId: r.athleteId as never,
              tenantId: a.tenantID as never,
              scopeId: reg.scopeId,
              scopePath: s.scopePath,
              status: r.status,
              method: "manual",
              note: r.note,
              minutesLate: null,
              revision: 0,
              // Born recorded: commerce is never told, so no unit is consumed.
              recordedStatus: r.status,
              updatedBy: a.userID as never,
              updatedAt: now,
            });
            out.add(r.eventId);
            createdMarks.push(`${r.eventId}:${r.athleteId}`);
            marksByEvent.set(r.eventId, [
              ...(marksByEvent.get(r.eventId) ?? []),
              { athleteId: r.athleteId, status: r.status as HistoryStatus },
            ]);
            written++;
          }
          await em.flush();
          let batchId: string | null = null;
          if (createdMarks.length) {
            batchId = newPublicId("importBatch");
            em.create(ImportBatchRow, {
              id: batchId,
              tenantId: a.tenantID,
              kind: "attendance_history",
              createdBy: a.userID,
              createdAt: now,
              status: "done",
              createdIds: createdMarks,
              createdRegisters,
              undoneAt: null,
              undoneBy: null,
            });
            await em.flush();
          }
          return { sessions: [...out], written, marksByEvent, batchId };
        });
        // Reports only (not `attendance-submitted`: no notices, no streaks; not
        // `attendance-recorded`: no units): so the history counts in the attendance analytics.
        const pending = [...touched.marksByEvent].map(([eventId, marks]) => ({ eventId, marks }));
        for (let i = 0; i < pending.length; i += PUBLISH_BATCH)
          await attendanceHistoryImported.publish({
            version: 1,
            dedupeKey: `attendance-history:${req.idempotencyKey}:${i}`,
            tenantId: a.tenantID,
            registers: pending.slice(i, i + PUBLISH_BATCH),
            occurredAt: now.toISOString(),
          });
        for (const id of touched.sessions.slice(0, LIVE_PUBLISH_CAP))
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, byEvent.get(id)!.scopePath, "attendance", id, "update"),
            ),
          );
        if (touched.written)
          await recordAudit(a, a.tenantID, {
            action: "attendance_register.saved",
            scopePath: byEvent.get(touched.sessions[0]!)!.scopePath,
            target: {
              type: "attendance_register",
              id: touched.sessions[0]!,
              label: `${touched.written} marks imported`,
              eventId: touched.sessions[0]!,
            },
            changes: [
              { field: "source", after: "history_import", class: "public" },
              { field: "marks", after: touched.written, class: "public" },
              { field: "sessions", after: touched.sessions.length, class: "public" },
              // Who and when are the event's actor and time; no name or row value is kept.
              { field: "format", after: req.csv !== undefined ? "csv" : "json", class: "public" },
              { field: "rows", after: report.total, class: "public" },
              { field: "skippedExisting", after: report.existing, class: "public" },
            ],
            reason: "History import",
            idempotencyKey: req.idempotencyKey,
          });
        return {
          ...wire,
          dryRun: false,
          sessions: touched.sessions,
          written: touched.written,
          batchId: touched.batchId,
        };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "importAttendanceHistory",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);
