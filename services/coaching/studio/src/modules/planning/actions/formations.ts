import {
  checkFormationDraft,
  formationLineupUsage,
  lineupFormationIn,
  formation as builtIn,
  type Formation,
  type FormationDraft,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../../../../../lib/auth-data";
import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { recordAudit } from "../../studio/functions/audit-publish";
import { idempotencyStore } from "../../../infra/cache";
import {
  FormationRow,
  LineupRow,
  type FormationEntity,
  type FormationShape,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { checkVersion, isAcademyEditor, requireStaff } from "../../boards/services/shared";
import type { FormationSlotWire, StudioFormationWire } from "../../studio/functions/wire";
import type { ActionContext } from "../../../../../../lib/kit/action";
import { gate } from "../../studio/functions/gate";

/*
 * Academy formations (row 2.67): a tenant's own shapes beside the built-in library.
 *
 *   read    any Studio user (`studio.use`)
 *   create  any Studio user — "Save as formation" from a board
 *   edit    its creator, or an academy editor (`studio.academy.edit`)
 *
 * An edit bumps `version` and keeps the previous shape in `history`; lineups pin the version
 * they were picked against, so an older lineup keeps rendering its original shape.
 */

const canEditFormation = (a: AuthData, f: FormationEntity) =>
  f.ownerUserId === a.userID || isAcademyEditor(a);

/** The formation at `version` (default: current), or null when that version never existed. */
export function formationWire(
  a: AuthData,
  f: FormationEntity,
  version: number = f.version,
  usedInLineups = 0,
): StudioFormationWire | null {
  const shape: FormationShape | undefined =
    version === f.version
      ? { version: f.version, name: f.name, area: f.area, slots: f.slots }
      : f.history.find((h) => h.version === version);
  if (!shape) return null;
  return {
    id: f.id,
    sportKey: f.sportKey,
    format: f.format,
    name: shape.name,
    area: shape.area,
    phase: f.phase,
    slots: shape.slots,
    version: shape.version,
    ownerUserId: f.ownerUserId,
    updatedAt: f.updatedAt.toISOString(),
    canEdit: canEditFormation(a, f),
    usedInLineups,
  };
}

/** Live lineups per academy formation ("Used in 6 lineups"). */
async function lineupUsage(em: EntityManager): Promise<Map<string, number>> {
  const lineups = await em.find(LineupRow, { archivedAt: null }, { limit: 2000 });
  return formationLineupUsage(lineups.map((l) => ({ formationId: lineupFormationIn(l.content) })));
}

/** The wire shape as the domain's `Formation` (for `formation(id, custom)` and placement). */
export const asFormation = (w: StudioFormationWire): Formation => w as unknown as Formation;

/**
 * Resolves a lineup's formation: a built-in by id, or an academy formation at the pinned
 * version (default: its current one). `custom` is null for built-ins.
 */
export async function resolveLineupFormation(
  em: EntityManager,
  a: AuthData,
  id: string,
  version: number | null | undefined,
): Promise<{ fm: Formation; custom: StudioFormationWire | null } | null> {
  const b = builtIn(id);
  if (b) return { fm: b, custom: null };
  if (!id.startsWith("fmn_")) return null;
  const row = await em.findOne(FormationRow, { id: id as never });
  const w = row ? formationWire(a, row, version ?? row.version) : null;
  return w ? { fm: asFormation(w), custom: w } : null;
}

interface FormationFields {
  name: string;
  area: string;
  phase: string;
  slots: FormationSlotWire[];
}

function validDraft(sportKey: string, format: string, req: FormationFields): FormationDraft {
  const d = {
    sportKey,
    format,
    name: req.name.trim(),
    area: req.area,
    phase: req.phase,
    slots: req.slots.map((s) => ({ ...s, role: s.role.trim() })),
  } as FormationDraft;
  const problem = checkFormationDraft(d);
  if (problem) throw coded.invalidArgument("studio_formations_invalid_input", problem);
  return d;
}

/** Input checks of `studioFormations`: the generated wrapper runs them after the permission check. */
export function prepareStudioFormations(
  a: ActionContext["a"],
  _q: { sportKey?: Query<"sportKey"> },
) {
  requireStaff(a);
}

/** The body of `studioFormations`: the generated wrapper does the session, the permission, the transaction. */
export async function studioFormationsHandler(
  { a, em }: ActionContext,
  q: { sportKey?: Query<"sportKey"> },
  _prepared: ReturnType<typeof prepareStudioFormations>,
): Promise<{ formations: StudioFormationWire[] }> {
  const rows = await em.find(
    FormationRow,
    { archivedAt: null, ...(q.sportKey ? { sportKey: q.sportKey } : {}) },
    { orderBy: { name: "asc" }, limit: 200 },
  );
  const usage = await lineupUsage(em);
  return {
    formations: rows.map((f) => formationWire(a, f, f.version, usage.get(f.id) ?? 0)!),
  };
}

interface CreateFormationRequest extends FormationFields {
  idempotencyKey: Header<"Idempotency-Key">;
  sportKey: string;
  format: string;
}

/** Save a new academy formation (e.g. "Save as formation" from a board). */
export const createStudioFormation = api(
  { expose: true, auth: true, method: "POST", path: "/studio/formations" },
  async (req: CreateFormationRequest): Promise<StudioFormationWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const d = validDraft(req.sportKey, req.format, req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createStudioFormation",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const f = await withTenant(orm, a, async (em) => {
            const row = em.create(FormationRow, {
              id: newPublicId("studioFormation"),
              tenantId: a.tenantID as never,
              sportKey: d.sportKey,
              format: d.format,
              name: d.name,
              area: d.area,
              phase: d.phase,
              slots: [...d.slots],
              history: [],
              ownerUserId: a.userID as never,
              version: 1,
              updatedAt: new Date(),
              archivedAt: null,
            });
            await em.flush();
            return row;
          });
          await audit(a, f, req.idempotencyKey);
          return formationWire(a, f)!;
        },
      );
    }),
);

interface UpdateFormationRequest extends FormationFields {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  version: number;
}

/** Edit an academy formation: a new version; earlier versions stay for pinned lineups. */
export const updateStudioFormation = api(
  { expose: true, auth: true, method: "PATCH", path: "/studio/formations/:id" },
  async (req: UpdateFormationRequest): Promise<StudioFormationWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateStudioFormation",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const f = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(FormationRow, { id: req.id as never, archivedAt: null });
            if (!row) throw coded.notFound("studio_formation_not_found", "formation not found");
            if (!canEditFormation(a, row))
              throw coded.permissionDenied(
                "studio_only_its_creator_or_academy_admin",
                "only its creator or an academy admin edits it",
              );
            checkVersion(row, req.version, "formation");
            // Format and sport stay: a lineup pinned to v1 must still fit its surface.
            const d = validDraft(row.sportKey, row.format, req);
            Object.assign(row, {
              history: [
                ...row.history,
                { version: row.version, name: row.name, area: row.area, slots: row.slots },
              ],
              name: d.name,
              area: d.area,
              phase: d.phase,
              slots: [...d.slots],
              version: row.version + 1,
              updatedAt: new Date(),
            });
            await em.flush();
            return row;
          });
          await audit(a, f, req.idempotencyKey);
          return formationWire(a, f)!;
        },
      );
    }),
);

/**
 * Archive an academy formation (its creator or an academy editor). It leaves the list and the
 * pickers; lineups that use it keep their pinned version. A second call is not_found.
 */
export async function archiveFormation(
  em: EntityManager,
  a: AuthData,
  id: string,
  now: Date,
): Promise<{ label: string; inLineups: number }> {
  const row = await em.findOne(FormationRow, { id, archivedAt: null });
  if (!row) throw coded.notFound("studio_formation_not_found", "formation not found");
  if (!canEditFormation(a, row))
    throw coded.permissionDenied(
      "studio_you_cannot_archive_this_formation",
      "only its creator or an academy admin archives it",
    );
  const inLineups = (await lineupUsage(em)).get(row.id) ?? 0;
  row.archivedAt = now;
  await em.flush();
  return { label: row.name, inLineups };
}

async function audit(
  a: ReturnType<typeof tenantCaller>,
  f: FormationEntity,
  idempotencyKey: string,
): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action: "studio_formation.saved",
    scopePath: a.grantedPaths[0] ?? "root",
    target: { type: "studio_formation", id: f.id, label: f.name },
    changes: [{ field: "version", after: f.version, class: "public" }],
    idempotencyKey,
  });
}
