import {
  placementsChangedSinceImport,
  planUndo,
  type ImportedRow,
  type RowUse,
  type UndoPlan,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { APIError, ErrCode, api } from "encore.dev/api";
import { attendance, commerce, settings } from "~encore/clients";

import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { isOwnerOrAdmin, isOwnerOrAdminOn } from "../../../../../../platform/service-kit/relations";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { AthleteRow, EnrollmentRow, ImportBatchRow } from "../../../database/entities/entities";
import { archiveOneAthlete } from "./athletes.action";
import { getOrm } from "../../../database/orm";

/*
 * Undo for an athlete import (row MS-1e / ACA-688): the record of a run and the owner's way to take it out again.
 *
 * What "undo" means here is the console's own "delete": the athletes the run CREATED are ARCHIVED, with the reason "Import undone".
 * Nothing is deleted, so history, invoices, attendance and the audit trail keep them, and an archived athlete can be restored from
 * its page. Archiving ends the athlete's open team places, and a restore does not bring them back, so the preview counts them and
 * says so. Lead ruling 1c (an age limit, a usage check and a confirm): an athlete someone has worked on since the import is IN USE
 * and stays, counted in the preview and the answer: one with attendance since the import (attendance answers), one with a payment
 * since (commerce answers), or one whose team place a person made or changed after the import (`placementsChangedSinceImport`). A
 * failure of either service refuses the plan (closed), never "free". The preview says what the undo does not touch
 * (`IMPORT_UNDO_LIMITS`): the guardians' accounts the run created or matched, family invites that already went out, and changes made
 * to an athlete's own details since (it is archived all the same).
 *
 * The batch holds athlete ids only, written in the same transaction as each athlete, so a background run that resumes after a crash
 * adds to the same batch (`run_key` is the import's idempotency key). An undo renames the run key, so a resumed import after an undo
 * starts a fresh batch that can be undone in turn. Only an academy owner or admin can read or undo a batch, and only one whose
 * athletes all sit inside the part of the academy they manage (the archive's own `athletes.status` and owner or admin on each
 * athlete's place): one outside refuses the whole undo. An athlete the archive itself refuses is kept and counted; any other failure stops the undo with the batch still
 * open, so the same undo can be asked again (an athlete already archived is a no-op). The window is the academy's setting
 * `attendance.importUndoDays` (default 14, the same setting as the session imports), enforced by the pure rule `planUndo`.
 */

const ONLY_OWNER = "only an academy owner or admin can undo an import";
const ATHLETE_TABLE = "athletes";
const REASON = "Import undone";
const DEFAULT_DAYS = 14;
const MAX_DAYS = 60;
/** Athletes per lookup, so one query never carries an unbounded list. */
const CHUNK = 500;

export const IMPORT_UNDO_LIMITS =
  "The athletes this import created are archived, not deleted, and their team places end. You can restore an athlete from its page, but its team places stay ended. An athlete with attendance, a payment or a team place changed since the import stays. Guardian accounts, family invites that already went out and changes to an athlete's details are not undone.";

function owner() {
  const a = tenantCaller();
  if (!isOwnerOrAdmin(a))
    throw coded.permissionDenied("people_import_owner_or_admin_only", ONLY_OWNER);
  return a;
}

type Caller = ReturnType<typeof owner>;

const notFound = () => coded.notFound("people_import_not_found", "import not found");

const batchStatus = (s: string): "done" | "undone" => (s === "undone" ? "undone" : "done");

/** The window an undo may still be asked in: the academy's setting, default 14, never above the ceiling. */
async function undoWindowDays(tenantId: string): Promise<number> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "attendance." });
  const v = entries.find((e) => e.key === "attendance.importUndoDays")?.value;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_DAYS ? v : DEFAULT_DAYS;
}

export interface ImportBatchWire {
  id: string;
  kind: "athletes";
  status: "done" | "undone";
  createdAt: string;
  /** How many athletes the run created. */
  count: number;
  /** Of those, how many are not archived now (what an undo could still archive). */
  stillActive: number;
  /** When the run was undone; null while it is open. */
  undoneAt: string | null;
}

/** The athlete imports of this academy, newest first (the first 50), for the owner's "Undo this import". */
export const listAthleteImports = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/imports" },
  async (): Promise<{ items: ImportBatchWire[] }> =>
    guard(async () => {
      const a = owner();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          ImportBatchRow,
          { kind: "athletes" },
          { orderBy: { createdAt: "desc" }, limit: 50 },
        );
        const ids = [...new Set(rows.flatMap((r) => r.createdIds))];
        const archived = new Set<string>();
        for (let i = 0; i < ids.length; i += CHUNK)
          for (const r of await em.find(
            AthleteRow,
            { id: { $in: ids.slice(i, i + CHUNK) }, status: "archived" },
            { fields: ["id"], filters: { scope: false } },
          ))
            archived.add(r.id);
        return {
          items: rows.map((r): ImportBatchWire => ({
            id: r.id,
            kind: "athletes",
            status: batchStatus(r.status),
            createdAt: r.createdAt.toISOString(),
            count: r.createdIds.length,
            stillActive: r.createdIds.filter((id) => !archived.has(id)).length,
            undoneAt: r.undoneAt ? r.undoneAt.toISOString() : null,
          })),
        };
      });
    }),
);

/**
 * The usage check of the other services (lead ruling 1c): an athlete with an attendance mark or a payment since the import is in use
 * and stays. Asked of attendance and commerce outside any transaction here; a refusal or failure of either fails the plan (closed).
 */
async function usedElsewhere(
  ids: readonly string[],
  since: Date,
): Promise<{ marked: Set<string>; paid: Set<string> }> {
  const marked = new Set<string>();
  const paid = new Set<string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const [m, p] = await Promise.all([
      attendance.athletesMarkedSince({ athleteIds: chunk, since: since.toISOString() }),
      commerce.athletesPaidSince({ athleteIds: chunk, since: since.toISOString() }),
    ]);
    for (const id of m.athleteIds) marked.add(id);
    for (const id of p.athleteIds) paid.add(id);
  }
  return { marked, paid };
}

interface LiveAthlete {
  id: string;
  scopePath: string;
  createdAt: string;
}

interface PlanResult {
  plan: UndoPlan;
  /** Athletes of this import that are archived already (or gone). */
  alreadyGone: number;
  /** Athletes that stay because someone worked on them since the import. */
  inUse: number;
  /** Open team places that end when the planned athletes are archived. */
  placementsEnding: number;
  status: "done" | "undone";
}

async function planFor(orm: MikroORM, a: Caller, batchId: string): Promise<PlanResult> {
  const read = await withTenant(orm, a, async (em) => {
    const row = await em.findOne(ImportBatchRow, { id: batchId });
    if (!row || row.kind !== "athletes") throw notFound();
    const ids = row.createdIds;
    // An athlete the academy has since removed from the register, or one already archived, is not part of what an undo could do.
    const live: LiveAthlete[] = [];
    for (let i = 0; i < ids.length; i += CHUNK)
      for (const r of await em.find(
        AthleteRow,
        { id: { $in: ids.slice(i, i + CHUNK) } },
        { filters: { scope: false } },
      ))
        if (r.status !== "archived")
          live.push({ id: r.id, scopePath: r.scopePath, createdAt: r.createdAt.toISOString() });
    // Every team place of the live athletes, open or ended: what a person did to them since, and what an archive would end.
    const placements = new Map<string, { createdAt: string; updatedAt: string; open: boolean }[]>();
    const liveIds = live.map((l) => l.id);
    for (let i = 0; i < liveIds.length; i += CHUNK)
      for (const e of await em.find(
        EnrollmentRow,
        { athleteId: { $in: liveIds.slice(i, i + CHUNK) } },
        { filters: { scope: false } },
      ))
        placements.set(e.athleteId, [
          ...(placements.get(e.athleteId) ?? []),
          {
            createdAt: e.createdAt.toISOString(),
            updatedAt: e.updatedAt.toISOString(),
            open: e.endedOn === null || e.endedOn === undefined,
          },
        ]);
    return {
      id: row.id,
      createdAt: row.createdAt,
      status: batchStatus(row.status),
      total: ids.length,
      live,
      placements,
    };
  });
  const elsewhere =
    read.status === "done" && read.live.length
      ? await usedElsewhere(
          read.live.map((l) => l.id),
          read.createdAt,
        )
      : { marked: new Set<string>(), paid: new Set<string>() };
  const usage: RowUse[] = [];
  for (const l of read.live) {
    const usedBy: string[] = [];
    if (elsewhere.marked.has(l.id)) usedBy.push("attendance since the import");
    if (elsewhere.paid.has(l.id)) usedBy.push("a payment since the import");
    const changed = placementsChangedSinceImport(l.createdAt, read.placements.get(l.id) ?? []);
    if (changed > 0)
      usedBy.push(
        changed === 1
          ? "a team place changed since the import"
          : `${changed} team places changed since the import`,
      );
    if (usedBy.length) usage.push({ table: ATHLETE_TABLE, id: l.id, usedBy });
  }
  const outsideReach: ImportedRow[] = read.live
    .filter((l) => !can(a, "athletes.status", l.scopePath) || !isOwnerOrAdminOn(a, l.scopePath))
    .map((l) => ({ table: ATHLETE_TABLE, id: l.id }));
  const plan = planUndo(
    {
      id: read.id,
      importedAt: read.createdAt.toISOString(),
      status: read.status,
      created: read.live.map((l) => ({ table: ATHLETE_TABLE, id: l.id })),
    },
    usage,
    { order: [ATHLETE_TABLE], maxAgeDays: await undoWindowDays(a.tenantID), outsideReach },
    new Date().toISOString(),
  );
  const placementsEnding = plan.ok
    ? plan.remove.reduce(
        (n, r) => n + (read.placements.get(r.id) ?? []).filter((p) => p.open).length,
        0,
      )
    : 0;
  return {
    plan,
    alreadyGone: read.total - read.live.length,
    inUse: usage.length,
    placementsEnding,
    status: read.status,
  };
}

export interface ImportUndoPreviewWire {
  batchId: string;
  undoable: boolean;
  reason: string | null;
  /** Athletes that would be archived. */
  willArchive: number;
  /** Athletes of this import that are archived already. */
  alreadyArchived: number;
  /** Athletes that stay because someone worked on them since the import (attendance, a payment, a team place). */
  inUse: number;
  /** Open team places that end with the archive; a restore does not bring them back. */
  placementsEnding: number;
  limits: string;
}

/** What an undo of this athlete import would do: read it before confirming. Changes nothing. */
export const undoAthleteImportPreview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/imports/:batchId/undo-preview",
  },
  async (req: { batchId: string }): Promise<ImportUndoPreviewWire> =>
    guard(async () => {
      const a = owner();
      const r = await planFor(await getOrm(), a, req.batchId);
      return {
        batchId: req.batchId,
        undoable: r.plan.ok,
        reason: r.plan.ok ? null : r.plan.reason,
        willArchive: r.plan.ok ? r.plan.counts.remove : 0,
        alreadyArchived: r.alreadyGone,
        inUse: r.plan.ok ? r.inUse : 0,
        placementsEnding: r.placementsEnding,
        limits: IMPORT_UNDO_LIMITS,
      };
    }),
);

export interface UndoAthleteImportRequest {
  idempotencyKey: string;
  batchId: string;
  /** Must be true: the person has read the preview. */
  confirm: boolean;
}

export interface UndoAthleteImportResult {
  archived: number;
  /** Athletes the archive refused for this caller: they stay. */
  kept: number;
  /** Athletes that stay because someone worked on them since the import. */
  inUse: number;
}

/** A refusal of one athlete's archive that leaves it standing (counted as kept); anything else stops the undo. */
const isRefusal = (e: unknown): boolean =>
  e instanceof APIError && (e.code === ErrCode.PermissionDenied || e.code === ErrCode.NotFound);

export const undoAthleteImport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/imports/:batchId/undo",
  },
  async (req: UndoAthleteImportRequest): Promise<UndoAthleteImportResult> =>
    guard(async () => {
      const a = owner();
      if (req.confirm !== true)
        throw coded.invalidArgument(
          "people_undo_confirmation_needed",
          "read the preview, then confirm the undo",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "undoAthleteImport",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { plan, inUse: used } = await planFor(orm, a, req.batchId);
          if (!plan.ok) throw coded.failedPrecondition("people_import_not_undoable", plan.reason);
          let archived = 0;
          let kept = 0;
          // Each athlete stands alone: one the archive refuses for this caller stays and is counted, never forced. Any other
          // failure (a database or downstream error) stops here with the batch still open: the same undo can be asked again.
          for (const row of plan.remove) {
            try {
              await archiveOneAthlete(orm, a, row.id, REASON);
              archived += 1;
            } catch (e) {
              if (!isRefusal(e)) throw e;
              kept += 1;
            }
          }
          // Marked undone only after the archiving. The run key is set free, so a resumed import after the undo starts a new batch.
          await withTenant(orm, a, async (em) => {
            const row = await em.findOne(ImportBatchRow, { id: req.batchId });
            if (!row) throw notFound();
            row.status = "undone";
            row.undoneAt = new Date();
            row.undoneBy = a.userID;
            row.runKey = `${row.runKey}:undone:${row.id}`;
            await em.flush();
          });
          await recordAudit(a, a.tenantID, {
            action: "athlete.import_undone",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "athlete", id: req.batchId, label: "import undone" },
            changes: [
              { field: "archived", after: archived, class: "public" },
              { field: "kept", after: kept, class: "public" },
              { field: "inUse", after: used, class: "public" },
            ],
            reason: REASON,
            idempotencyKey: req.idempotencyKey,
          });
          return { archived, kept, inUse: used };
        },
      );
    }),
);
