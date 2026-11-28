import {
  drillPlanUsage,
  filterDrills,
  forkDrill,
  planBlocksIn,
  validateDrillDraft,
  type DrillQuery,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { BoardRow, DrillRow, PlanRow } from "./entities";
import { getOrm } from "./orm";
import {
  canEditDrill,
  canReadDrill,
  drillOf,
  drillView,
  isAcademyEditor,
  requireStaff,
} from "./shared";
import type { DrillDraftWire, StudioDrillViewWire } from "./wire";

/** Drills the caller can see: their own, the academy library, templates. */
export const studioDrills = api(
  { expose: true, auth: true, method: "GET", path: "/studio/drills" },
  async (q: {
    q?: Query<"q">;
    sportKey?: Query<"sportKey">;
    category?: Query<"category">;
    source?: Query<"source">;
  }): Promise<{ drills: StudioDrillViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = (await em.find(DrillRow, { archivedAt: null }, { limit: 1000 })).filter((d) =>
          canReadDrill(a, d),
        );
        const byId = new Map(rows.map((d) => [d.id as string, d]));
        const shown = filterDrills(rows.map(drillOf), q as DrillQuery);
        const usage = await planUsage(em);
        return { drills: shown.map((d) => drillView(a, byId.get(d.id)!, usage.get(d.id) ?? 0)) };
      });
    }),
);

/** Live session plans per drill ("In 3 session plans"; the archive dialog's "plans that use it"). */
async function planUsage(em: EntityManager): Promise<Map<string, number>> {
  const plans = await em.find(PlanRow, { archivedAt: null }, { limit: 2000 });
  return drillPlanUsage(plans.map((p) => ({ blocks: planBlocksIn(p.content) })));
}

interface SaveDrillRequest extends DrillDraftWire {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  sportKey: string;
  /** own (default) | academy (studio.academy.edit). */
  source?: string;
  boardId?: string | null;
  version?: number;
}

/** Create or update an own / academy drill (templates are read-only; fork them). */
export const saveStudioDrill = api(
  { expose: true, auth: true, method: "POST", path: "/studio/drills" },
  async (req: SaveDrillRequest): Promise<StudioDrillViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      const v = validateDrillDraft(req);
      if (!v.ok)
        throw coded.invalidArgument(
          "studio_drills_invalid_input",
          Object.values(v.errors)[0] ?? "the drill isn't valid",
        );
      const { title, category, ...rest } = v.draft;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveStudioDrill",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const d = await withTenant(orm, a, async (em) => {
            if (
              req.boardId &&
              !(await em.findOne(BoardRow, { id: req.boardId as never, archivedAt: null }))
            )
              throw coded.notFound("studio_board_not_found", "board not found");
            if (req.id) {
              const drill = await em.findOne(DrillRow, { id: req.id as never, archivedAt: null });
              if (!drill || !canReadDrill(a, drill))
                throw coded.notFound("studio_drill_not_found", "drill not found");
              if (!canEditDrill(a, drill))
                throw coded.permissionDenied(
                  "studio_drills_permission_denied",
                  drill.source === "template"
                    ? "templates are read-only — make a copy"
                    : "you can't edit this drill",
                );
              if (req.version === undefined)
                throw coded.invalidArgument(
                  "studio_drill_update_needs_its_version",
                  "a drill update needs its version",
                );
              if (req.version !== drill.version)
                throw coded.aborted(
                  "studio_this_drill_was_changed_by_someone_else",
                  "this drill was changed by someone else — reload to see their changes",
                );
              Object.assign(drill, {
                title,
                category,
                draft: rest,
                sportKey: req.sportKey,
                boardId: req.boardId === undefined ? drill.boardId : req.boardId,
                updatedBy: a.userID,
                updatedByName: a.displayName,
                version: drill.version + 1,
                updatedAt: now,
              });
              await em.flush();
              return drill;
            }
            const source = req.source ?? "own";
            if (source !== "own" && source !== "academy")
              throw coded.invalidArgument(
                "studio_source_is_own_academy",
                "source is own | academy",
              );
            if (source === "academy" && !isAcademyEditor(a))
              throw coded.permissionDenied(
                "studio_only_owners_and_admins_edit_academy",
                "only owners and admins edit the academy library",
              );
            const newDrill = em.create(DrillRow, {
              id: newPublicId("drill"),
              tenantId: a.tenantID as never,
              sportKey: req.sportKey,
              source,
              ownerUserId: source === "own" ? a.userID : null,
              boardId: req.boardId ?? null,
              title,
              category,
              draft: rest,
              updatedBy: a.userID,
              updatedByName: a.displayName,
              version: 1,
              updatedAt: now,
              archivedAt: null,
            });
            await em.flush();
            return newDrill;
          });
          await recordAudit(a, a.tenantID, {
            action: "drill.saved",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "drill", id: d.id, label: d.title },
            changes: [
              { field: "source", after: d.source, class: "public" },
              { field: "version", after: d.version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return drillView(a, d, (await withTenant(orm, a, planUsage)).get(d.id) ?? 0);
        },
      );
    }),
);

/** Copy a template / academy drill (and its diagram) into the caller's own drills. */
export const forkStudioDrill = api(
  { expose: true, auth: true, method: "POST", path: "/studio/drills/:id/fork" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<StudioDrillViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireStaff(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "forkStudioDrill",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const drill = await withTenant(orm, a, async (em) => {
            const src = await em.findOne(DrillRow, { id: req.id as never, archivedAt: null });
            if (!src || !canReadDrill(a, src))
              throw coded.notFound("studio_drill_not_found", "drill not found");
            const now = new Date();
            const copy = forkDrill(
              drillOf(src),
              newPublicId("drill") as never,
              a.userID as never,
              now.toISOString(),
            );
            const d = em.create(DrillRow, {
              id: copy.id,
              tenantId: a.tenantID as never,
              sportKey: copy.sportKey,
              source: "own",
              ownerUserId: a.userID,
              boardId: null,
              title: copy.title,
              category: copy.category,
              draft: src.draft,
              updatedBy: a.userID,
              updatedByName: a.displayName,
              version: 1,
              updatedAt: now,
              archivedAt: null,
            });
            const diagram = src.boardId
              ? await em.findOne(BoardRow, { id: src.boardId as never, archivedAt: null })
              : null;
            if (diagram) {
              const b = em.create(BoardRow, {
                ...diagram,
                id: newPublicId("board"),
                ownerUserId: a.userID as never,
                teamId: null,
                scopePath: null,
                drillId: d.id,
                version: 1,
                updatedAt: now,
                archivedAt: null,
              });
              d.boardId = b.id;
            }
            await em.flush();
            return d;
          });
          await recordAudit(a, a.tenantID, {
            action: "drill.saved",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "drill", id: drill.id, label: drill.title },
            changes: [{ field: "forkedFrom", after: req.id, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return drillView(a, drill);
        },
      );
    }),
);
