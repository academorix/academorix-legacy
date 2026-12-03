import {
  validateSessionHistoryImport,
  type SessionHistoryRow,
  type SessionHistoryReport,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { config } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { assertRealDataImportAllowed, RESIDENCY_INTERIM_EU_FLAG } from "#lib/residency-interim";
import { announce, recordChange } from "#lib/realtime/changes";
import { isOwnerOrAdmin, isOwnerOrAdminOn } from "#lib/relations";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { EventRow, ImportBatchRow, TeamRow, type Team } from "../../../database/entities/entities";
import { sessionHistoryImported } from "../../../infra/topics";
import { loadCalendar } from "../services/model.service";
import { getOrm } from "../../../database/orm";
import { lockCalendar } from "../functions/sessions.function";
import { gate } from "../functions/gate.function";

/*
 * `POST /schedule/sessions/history` (backlog J2) — load a migrating academy's past sessions.
 *
 * `POST /schedule/sessions` refuses the past by design and stays that way; this is a separate,
 * owner-only door for a real tenant's history:
 *   - the caller is an owner (role) and holds `events.manage` on every team in the file (IAM has
 *     no dedicated import permission for sessions; `athletes.import` is the people file's);
 *   - every session must be over already, at most 10 years old and not after the calendar
 *     season's last day; at most 1000 rows, CSV or JSON rows with the same keys;
 *   - `external_id` (the id in the old system) makes a re-run safe: a session already loaded is
 *     reported as `exists` and left as it is;
 *   - dry run = the per-row report, nothing written;
 *   - SILENT: nothing is published on `session-changed` (that topic fans out to family and
 *     coach notifications, calendar sync, reports and commerce's unit release), no RSVP rows are
 *     made (no reminders chase history) and no trial event goes out. The only signal is the ids-only
 *     live record change so open tables refresh;
 *   - audited once as an import (ids and counts only).
 * The demo writer (`demo-data.ts`) keeps its own guard and is unchanged.
 */

const MAX_BYTES = 1_000_000;
const LIVE_PUBLISH_CAP = 100;
const PUBLISH_BATCH = 200;

export type HistoryJsonRowWire = Record<string, string | number | null>;

interface ImportSessionHistoryRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** CSV text (header row: external_id, team, kind, title, start, duration_minutes, location, status). */
  csv?: string;
  /** The same fields as JSON rows. Send CSV or rows, not both. */
  rows?: HistoryJsonRowWire[];
  dryRun: boolean;
}

export interface SessionHistoryRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
  /** Already loaded by an earlier run (skipped). */
  exists: boolean;
}

export interface SessionHistoryResultWire {
  dryRun: boolean;
  total: number;
  /** Rows a commit creates (or created). */
  valid: number;
  /** Rows already loaded. */
  existing: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: SessionHistoryRowWire[];
  /** Public session ids a commit created (empty on a dry run). */
  created: string[];
  /** The run's record, for undoing it (`imb_…`); null on a dry run or when nothing was created. */
  batchId: string | null;
}

function wireOf(report: SessionHistoryReport) {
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

export const importSessionHistory = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/schedule/sessions/history" },
  async (req: ImportSessionHistoryRequest): Promise<SessionHistoryResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-3137: no real academy or child data while on interim EU hosting (fail closed).
      await assertRealDataImportAllowed(() =>
        config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG }),
      );
      await gate.requireModule("schedule", a.tenantID);
      if (!isOwnerOrAdmin(a))
        throw coded.permissionDenied(
          "scheduling_history_owner_or_admin_only",
          "only an academy owner or admin can load session history",
        );
      if ((req.csv?.length ?? 0) > MAX_BYTES)
        throw coded.invalidArgument(
          "scheduling_history_file_too_large",
          "the file is too large (1 MB max)",
        );
      const run = async (): Promise<SessionHistoryResultWire> => {
        const orm = await getOrm();
        const now = new Date();
        const prepared = await withTenant(orm, a, async (em) => {
          const cal = await loadCalendar(a.tenantID);
          const teams = (await em.find(TeamRow, { status: "active" })).filter(
            (t) => can(a, "events.manage", t.scopePath) && isOwnerOrAdminOn(a, t.scopePath),
          );
          const existing = (
            await em.find(EventRow, { externalId: { $ne: null } }, { filters: { scope: false } })
          ).map((e) => e.externalId as string);
          return { cal, teams, existing };
        });
        if (!prepared.teams.length)
          throw coded.permissionDenied(
            "scheduling_history_team_permission_missing",
            "missing permission events.manage on a team",
          );
        const report = validateSessionHistoryImport(
          { csv: req.csv, rows: req.rows },
          {
            teams: prepared.teams.map((t) => ({ id: t.id as string, name: t.name })),
            timeZone: prepared.cal.timeZone,
            now: now.toISOString(),
            seasonEndsOn: prepared.cal.season?.endsOn ?? null,
            existing: new Set(prepared.existing),
          },
        );
        const wire = wireOf(report);
        if (req.dryRun) return { ...wire, dryRun: true, created: [], batchId: null };
        if (report.fileErrors.length)
          throw coded.failedPrecondition("scheduling_history_file_invalid", report.fileErrors[0]!);
        if (report.invalid)
          throw coded.failedPrecondition(
            "scheduling_history_rows_invalid",
            `${report.invalid} row${report.invalid > 1 ? "s have" : " has"} errors — fix them (a dry run lists them) and send the file again`,
          );
        const todo = report.rows.flatMap((r) => (r.row && !r.exists ? [r.row] : []));
        if (!todo.length) return { ...wire, dryRun: false, created: [], batchId: null };
        const teamById = new Map(prepared.teams.map((t) => [t.id as string, t]));
        const made = await withTenant(orm, a, async (em) => {
          await lockCalendar(em, a.tenantID);
          // Re-read under the lock: a concurrent run may have loaded some of these.
          const taken = new Set(
            (
              await em.find(
                EventRow,
                { externalId: { $in: todo.map((r) => r.externalId) } },
                { filters: { scope: false } },
              )
            ).map((e) => e.externalId as string),
          );
          const out: { id: string; scopePath: string; row: SessionHistoryRow }[] = [];
          for (const r of todo) {
            if (taken.has(r.externalId)) continue;
            const e = createHistoryEvent(em, a.tenantID, teamById.get(r.teamId)!, r, now);
            out.push({ id: e.id as string, scopePath: e.scopePath, row: r });
          }
          await em.flush();
          // The run is recorded in the same transaction as the rows it made: the ids only, so it can be undone (history-undo.ts).
          let batch: string | null = null;
          if (out.length) {
            batch = newPublicId("importBatch");
            em.create(ImportBatchRow, {
              id: batch,
              tenantId: a.tenantID,
              kind: "session_history",
              createdBy: a.userID,
              createdAt: now,
              status: "done",
              createdIds: out.map((o) => o.id),
              undoneAt: null,
              undoneBy: null,
            });
            await em.flush();
          }
          return { out, batch };
        });
        const created = made.out;
        const batchId = made.batch;
        for (const c of created.slice(0, LIVE_PUBLISH_CAP))
          await announce(
            recordChanged.publish(recordChange(a.tenantID, c.scopePath, "event", c.id, "create")),
          );
        // Reports only (not `session-changed`: that one would notify families): so imported
        // sessions count in the attendance analytics.
        for (let i = 0; i < created.length; i += PUBLISH_BATCH)
          await sessionHistoryImported.publish({
            version: 1,
            dedupeKey: `session-history:${req.idempotencyKey}:${i}`,
            tenantId: a.tenantID,
            sessions: created.slice(i, i + PUBLISH_BATCH).map((c) => ({
              eventId: c.id,
              teamId: c.row.teamId,
              title: c.row.title,
              startsAt: c.row.startsAt,
              endsAt: c.row.endsAt,
              status: c.row.status,
              venue: c.row.venue,
            })),
            occurredAt: now.toISOString(),
          });
        if (created.length)
          await recordAudit(a, a.tenantID, {
            action: "session.created",
            scopePath: created[0]!.scopePath,
            target: {
              type: "session",
              id: created[0]!.id,
              label: `${created.length} sessions imported`,
            },
            changes: [
              { field: "source", after: "history_import", class: "public" },
              { field: "created", after: created.length, class: "public" },
              { field: "skippedExisting", after: report.existing, class: "public" },
              // Who and when are the event's actor and time; no name or row value is kept.
              { field: "format", after: req.csv !== undefined ? "csv" : "json", class: "public" },
              { field: "rows", after: report.total, class: "public" },
            ],
            reason: "History import",
            idempotencyKey: req.idempotencyKey,
          });
        return { ...wire, dryRun: false, created: created.map((c) => c.id), batchId };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "importSessionHistory",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);

/** One imported session: the same row `addEvent` writes, minus the pending RSVPs. */
function createHistoryEvent(
  em: EntityManager,
  tenantId: string,
  team: Team,
  r: SessionHistoryRow,
  now: Date,
) {
  return em.create(EventRow, {
    id: newPublicId("event"),
    tenantId: tenantId as never,
    scopeId: team.scopeId,
    scopePath: team.scopePath,
    teamId: team.id as never,
    branchScopeId: team.branchScopeId ?? null,
    sportKey: team.sportKey,
    kind: r.kind,
    status: r.status,
    title: r.title,
    startsAt: new Date(r.startsAt),
    endsAt: new Date(r.endsAt),
    meetAt: null,
    sessionPlanId: null,
    lineupId: null,
    venue: r.venue,
    notes: null,
    cancelReason: r.status === "cancelled" ? "Cancelled before the import" : null,
    seriesId: null,
    occurrenceKey: null,
    resourceIds: [],
    coachStaffIds: [],
    fixtureId: null,
    homeAway: null,
    externalId: r.externalId,
    importedAt: now,
    version: 1,
    lastChasedAt: null,
    createdAt: now,
    updatedAt: now,
  });
}
