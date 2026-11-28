import { planUndo, type RowUse, type UndoPlan } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { attendance, commerce, settings } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { isOwnerOrAdmin } from "../../lib/relations";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { AthleteRow, ImportBatchRow } from "./entities";
import { archiveOneAthlete } from "./athletes";
import { getOrm } from "./orm";

/*
 * Undo for an athlete import (row MS-1e / ACA-688): the record of a run and the owner's way to take it out again.
 *
 * What "undo" means here is the console's own "delete": the athletes the run CREATED are ARCHIVED, with the reason "Import undone".
 * Nothing is deleted, so history, invoices, attendance and the audit trail keep them, and an archived athlete can be restored. Even so
 * (lead ruling 1c: an age limit, a usage check and a confirm), an athlete with an attendance mark or a payment since the import is
 * IN USE and stays, counted in the preview and the answer (attendance and commerce answer for the ids; a failure refuses). The preview
 * says what the undo does not touch (`IMPORT_UNDO_LIMITS`): the guardians' accounts the run created or matched, family invites that
 * already went out, and anything a person changed on an athlete since (it is archived all the same; restore it from its page).
 *
 * The batch holds athlete ids only, appended row by row while the import runs, so a background run that resumes after a crash adds
 * to the same batch (`run_key` is the import's idempotency key). Only an academy owner or admin can read or undo a batch; an athlete
 * the caller may not archive is kept and counted, never forced. The window is the academy's setting `attendance.importUndoDays`
 * (default 14, the same setting as the session imports), enforced by the pure rule `planUndo`.
 */

const ONLY_OWNER = "only an academy owner or admin can undo an import";
const ATHLETE_TABLE = "athletes";
const REASON = "Import undone";
const DEFAULT_DAYS = 14;
const MAX_DAYS = 60;

export const IMPORT_UNDO_LIMITS =
  "The athletes this import created are archived, not deleted: you can restore any of them from its page. An athlete with attendance or a payment since the import stays. Guardian accounts, family invites that already went out and changes made since the import are not undone.";

function owner() {
  const a = tenantCaller();
  if (!isOwnerOrAdmin(a))
    throw coded.permissionDenied("people_import_owner_or_admin_only", ONLY_OWNER);
  return a;
}

const notFound = () => coded.notFound("people_import_not_found", "import not found");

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
}

/** The athlete imports of this academy, newest first (the first 50), for the owner's "Undo this import". */
export const listAthleteImports = api(
  { expose: true, auth: true, method: "GET", path: "/people/imports" },
  async (): Promise<{ items: ImportBatchWire[] }> =>
    guard(async () => {
      const a = owner();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          ImportBatchRow,
          { kind: "athletes" },
          { orderBy: { createdAt: "desc" }, limit: 50 },
        );
        return {
          items: rows.map((r) => ({
            id: r.id as string,
            kind: "athletes" as const,
            status: r.status as "done" | "undone",
            createdAt: r.createdAt.toISOString(),
            count: (r.createdIds as string[]).length,
          })),
        };
      });
    }),
);

const USAGE_CHUNK = 500;

/**
 * The usage check (lead ruling 1c): an athlete with an attendance mark or a payment since the import is in use and stays. Asked of
 * attendance and commerce outside any transaction here; a refusal or failure of either fails the plan (closed), never "free".
 */
async function inUse(ids: readonly string[], since: Date): Promise<RowUse[]> {
  const marked = new Set<string>();
  const paid = new Set<string>();
  for (let i = 0; i < ids.length; i += USAGE_CHUNK) {
    const chunk = ids.slice(i, i + USAGE_CHUNK);
    const [m, p] = await Promise.all([
      attendance.athletesMarkedSince({ athleteIds: chunk, since: since.toISOString() }),
      commerce.athletesPaidSince({ athleteIds: chunk, since: since.toISOString() }),
    ]);
    for (const id of m.athleteIds) marked.add(id);
    for (const id of p.athleteIds) paid.add(id);
  }
  const out: RowUse[] = [];
  for (const id of ids) {
    const usedBy: string[] = [];
    if (marked.has(id)) usedBy.push("attendance since the import");
    if (paid.has(id)) usedBy.push("a payment since the import");
    if (usedBy.length) out.push({ table: ATHLETE_TABLE, id, usedBy });
  }
  return out;
}

async function planFor(orm: MikroORM, a: ReturnType<typeof owner>, batchId: string) {
  const { batch, live, total } = await withTenant(orm, a, async (em) => {
    const row = await em.findOne(ImportBatchRow, { id: batchId as never });
    if (!row) throw notFound();
    const ids = row.createdIds as string[];
    // An athlete the academy has since removed from the register, or one already archived, is not part of what an undo could do.
    const active: string[] = [];
    const rows = ids.length
      ? await em.find(AthleteRow, { id: { $in: ids as never[] } }, { filters: { scope: false } })
      : [];
    for (const r of rows) if (r.status !== "archived") active.push(r.id as string);
    return { batch: row, live: active, total: ids.length };
  });
  const status = batch.status as "done" | "undone";
  const usage = status === "done" && live.length ? await inUse(live, batch.createdAt) : [];
  const plan: UndoPlan = planUndo(
    {
      id: batch.id as string,
      importedAt: batch.createdAt.toISOString(),
      status,
      created: live.map((id) => ({ table: ATHLETE_TABLE, id })),
    },
    usage,
    { order: [ATHLETE_TABLE], maxAgeDays: await undoWindowDays(a.tenantID) },
    new Date().toISOString(),
  );
  return { plan, alreadyGone: total - live.length, inUse: usage.length };
}

export interface ImportUndoPreviewWire {
  batchId: string;
  undoable: boolean;
  reason: string | null;
  /** Athletes that would be archived. */
  willArchive: number;
  /** Athletes of this import that are archived already. */
  alreadyArchived: number;
  /** Athletes that stay because they have attendance or a payment since the import. */
  inUse: number;
  limits: string;
}

/** What an undo of this athlete import would do: read it before confirming. Changes nothing. */
export const undoAthleteImportPreview = api(
  { expose: true, auth: true, method: "GET", path: "/people/imports/:batchId/undo-preview" },
  async (req: { batchId: string }): Promise<ImportUndoPreviewWire> =>
    guard(async () => {
      const a = owner();
      const { plan, alreadyGone, inUse: used } = await planFor(await getOrm(), a, req.batchId);
      return {
        batchId: req.batchId,
        undoable: plan.ok,
        reason: plan.ok ? null : plan.reason,
        willArchive: plan.ok ? plan.counts.remove : 0,
        alreadyArchived: alreadyGone,
        inUse: plan.ok ? used : 0,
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

export const undoAthleteImport = api(
  { expose: true, auth: true, method: "POST", path: "/people/imports/:batchId/undo" },
  async (
    req: UndoAthleteImportRequest,
  ): Promise<{ archived: number; kept: number; inUse: number }> =>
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
          // Each athlete stands alone: one the caller may not archive stays and is counted, never forced.
          for (const row of plan.remove) {
            try {
              await archiveOneAthlete(orm, a, row.id, REASON);
              archived += 1;
            } catch {
              kept += 1;
            }
          }
          // Marked done only after the archiving: a run cut short is asked again, and an athlete already archived is a no-op.
          await withTenant(orm, a, async (em) => {
            const row = await em.findOne(ImportBatchRow, { id: req.batchId as never });
            if (!row) throw notFound();
            row.status = "undone";
            row.undoneAt = new Date();
            row.undoneBy = a.userID as never;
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
