import {
  checkCurriculum,
  curriculumFits,
  CurriculumDraftSchema,
  PlanContentSchema,
  planFromUnit,
  SPORTS,
  unitTotals,
  type CurriculumContent,
  type CurriculumDrillInfo,
  type DrillCategory,
  type IntensityLevel,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged as liveChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../../studio/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CurriculumRow,
  DrillRow,
  PlanRow,
  type CurriculumEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  canEditTeam,
  canReadDrill,
  isAcademyEditor,
  planView,
  requireStaff,
  teamOr404,
  contentAs,
} from "../../boards/services/shared.service";
import type {
  CurriculumDrillInfoWire,
  CurriculumSummaryWire,
  CurriculumUnitWire,
  CurriculumViewWire,
  StudioPlanViewWire,
} from "../../studio/functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../../studio/functions/gate.function";
import { callerName } from "../../studio/actions/caller-name";

/*
 * Curricula (row 2.34): the academy's ordered teaching programme for a sport, optionally
 * narrowed to a level and an age group — units of drills from the drill library, in order.
 * Every coach (`studio.use`) reads them; academy editors (`studio.academy.edit`) write them;
 * a coach turns a unit into a session plan for a team they plan for (`studio.team.edit`), or
 * a personal plan. Tenant-level records: no scope, no personal data.
 */

const rootOf = (a: AuthData) =>
  [...a.grantedPaths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "root";

const contentOf = (c: CurriculumEntity) => contentAs<CurriculumContent>(c.content);

/** The library drills a set of curricula name, as `CurriculumDrillInfo` by id. */
async function libraryFor(
  em: EntityManager,
  a: AuthData,
  rows: readonly CurriculumEntity[],
): Promise<Map<string, CurriculumDrillInfo>> {
  const ids = [
    ...new Set(
      rows.flatMap((c) => contentOf(c).units.flatMap((u) => u.drills.map((d) => d.drillId))),
    ),
  ];
  if (!ids.length) return new Map();
  const drills = (
    await em.find(DrillRow, { id: { $in: ids as never[] }, archivedAt: null })
  ).filter((d) => canReadDrill(a, d));
  return new Map(
    drills.map((d) => {
      const draft = d.draft as { durationMin?: number; intensity?: number };
      return [
        d.id as string,
        {
          id: d.id as string,
          title: d.title,
          category: d.category as DrillCategory,
          durationMin: Number(draft.durationMin ?? 0),
          intensity: (Number(draft.intensity ?? 3) || 3) as IntensityLevel,
        },
      ];
    }),
  );
}

function summary(c: CurriculumEntity, lib: ReadonlyMap<string, CurriculumDrillInfo>) {
  const units = contentOf(c).units;
  const totals = units.map((u) => ({ unitId: u.id, ...unitTotals(u, lib) }));
  const wire: CurriculumSummaryWire = {
    id: c.id,
    sportKey: c.sportKey,
    title: c.title,
    level: c.level,
    ageGroup: c.ageGroup,
    status: c.status,
    units: units.length,
    drillCount: totals.reduce((n, t) => n + t.drills, 0),
    minutes: totals.reduce((n, t) => n + t.minutes, 0),
    updatedByName: c.updatedByName,
    updatedAt: c.updatedAt.toISOString(),
    version: c.version,
  };
  return { wire, totals };
}

function view(
  a: AuthData,
  c: CurriculumEntity,
  lib: ReadonlyMap<string, CurriculumDrillInfo>,
): CurriculumViewWire {
  const { wire, totals } = summary(c, lib);
  const content = contentOf(c);
  const named = new Set(content.units.flatMap((u) => u.drills.map((d) => d.drillId)));
  return {
    ...wire,
    content: {
      summary: content.summary,
      units: content.units.map((u) => ({
        id: u.id,
        title: u.title,
        focus: u.focus,
        drills: u.drills.map((d) => ({ ...d })),
      })),
    },
    library: [...lib.values()]
      .filter((d) => named.has(d.id))
      .map((d): CurriculumDrillInfoWire => ({
        id: d.id,
        title: d.title,
        category: d.category,
        durationMin: d.durationMin,
        intensity: d.intensity,
      })),
    totals,
    archivedAt: c.archivedAt?.toISOString() ?? null,
    canEdit: isAcademyEditor(a) && !c.archivedAt,
  };
}

const changed = (
  a: AuthData & { tenantID: string },
  id: string,
  op: "create" | "update" | "archive",
) => announce(liveChanged.publish(recordChange(a.tenantID, rootOf(a), "curriculum", id, op)));

// --- reads ---------------------------------------------------------------------------------------

/** Input checks of `studioCurricula`: the generated wrapper runs them after the permission check. */
export async function prepareStudioCurricula(
  a: ActionContext["a"],
  q: {
    sportKey?: Query<"sportKey">;
    teamId?: Query<"teamId">;
  },
) {
  requireStaff(a);
  const team = q.teamId ? await teamOr404(a, q.teamId) : null;
  const editor = isAcademyEditor(a);
  return { team, editor };
}

/** The body of `studioCurricula`: the generated wrapper does the session, the permission, the transaction. */
export async function studioCurriculaHandler(
  { a, em }: ActionContext,
  q: {
    sportKey?: Query<"sportKey">;
    teamId?: Query<"teamId">;
  },
  { team, editor }: Awaited<ReturnType<typeof prepareStudioCurricula>>,
): Promise<{ curricula: CurriculumSummaryWire[] }> {
  const rows = (
    await em.find(
      CurriculumRow,
      { archivedAt: null, ...(q.sportKey ? { sportKey: q.sportKey } : {}) },
      { orderBy: { title: "asc" }, limit: 300 },
    )
  )
    .filter((c) => editor || c.status === "published")
    .filter(
      (c) =>
        !team ||
        curriculumFits(
          { sportKey: c.sportKey as never, level: c.level, ageGroup: c.ageGroup },
          team,
        ),
    );
  const lib = await libraryFor(em, a, rows);
  const out = rows.map((c) => summary(c, lib).wire);
  out.sort(
    (x, y) =>
      Number(y.status === "published") - Number(x.status === "published") ||
      x.title.localeCompare(y.title),
  );
  return { curricula: out };
}

/** Input checks of `studioCurriculum`: the generated wrapper runs them after the permission check. */
export function prepareStudioCurriculum(a: ActionContext["a"], _req: { id: string }) {
  requireStaff(a);
}

/** The body of `studioCurriculum`: the generated wrapper does the session, the permission, the transaction. */
export async function studioCurriculumHandler(
  { a, em }: ActionContext,
  req: { id: string },
  _prepared: ReturnType<typeof prepareStudioCurriculum>,
): Promise<CurriculumViewWire> {
  const { id } = req;

  const c = await em.findOne(CurriculumRow, { id: id as never });
  if (!c || (c.status !== "published" && !isAcademyEditor(a)))
    throw coded.notFound("studio_curriculum_not_found", "curriculum not found");
  return view(a, c, await libraryFor(em, a, [c]));
}

// --- writes --------------------------------------------------------------------------------------

interface SaveCurriculumRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  sportKey: string;
  title: string;
  /** "" = every level. */
  level: string;
  /** "" = every age group. */
  ageGroup: string;
  /** draft | published */
  status: string;
  summary: string;
  units: CurriculumUnitWire[];
  /** The version the editor loaded (optimistic lock); required on update. */
  version?: number;
}

/** Create or update a curriculum. Academy editors (`studio.academy.edit`). */
export const saveStudioCurriculum = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/studio/curricula" },
  async (req: SaveCurriculumRequest): Promise<CurriculumViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      if (!isAcademyEditor(a))
        throw coded.permissionDenied(
          "studio_only_academy_editors_can_change_curricula",
          "Only academy editors can change curricula",
        );
      if (!Object.hasOwn(SPORTS, req.sportKey))
        throw coded.invalidArgument("studio_unknown_sport", "unknown sport");
      const parsed = CurriculumDraftSchema.safeParse({
        title: req.title,
        level: req.level,
        ageGroup: req.ageGroup,
        status: req.status,
        content: { summary: req.summary, units: req.units },
      });
      if (!parsed.success)
        throw coded.invalidArgument(
          "studio_curricula_invalid_input",
          parsed.error.issues[0]?.message ?? "The curriculum isn't valid",
        );
      const why = checkCurriculum(parsed.data);
      if (why) throw coded.invalidArgument("studio_curricula_invalid_input", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveStudioCurriculum",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            // Every drill must be one this editor can read, of the curriculum's sport.
            const ids = [
              ...new Set(parsed.data.content.units.flatMap((u) => u.drills.map((d) => d.drillId))),
            ];
            if (ids.length) {
              const found = (
                await em.find(DrillRow, { id: { $in: ids as never[] }, archivedAt: null })
              ).filter((d) => canReadDrill(a, d));
              const missing = ids.filter((id) => !found.some((d) => d.id === id));
              if (missing.length)
                throw coded.invalidArgument(
                  "studio_drill_in_curriculum_is_not_in_library",
                  "A drill in the curriculum isn't in the library",
                );
              if (found.some((d) => d.sportKey !== req.sportKey))
                throw coded.invalidArgument(
                  "studio_every_drill_must_be_of_curriculum_sport",
                  "Every drill must be of the curriculum's sport",
                );
            }
            const fields = {
              sportKey: req.sportKey,
              title: parsed.data.title,
              level: parsed.data.level,
              ageGroup: parsed.data.ageGroup,
              status: parsed.data.status,
              content: contentAs<Record<string, unknown>>(parsed.data.content),
              updatedBy: a.userID as never,
              updatedByName: await callerName(a),
              updatedAt: now,
            };
            let c: CurriculumEntity;
            let created = false;
            if (req.id) {
              const row = await em.findOne(CurriculumRow, { id: req.id as never });
              if (!row) throw coded.notFound("studio_curriculum_not_found", "curriculum not found");
              if (row.archivedAt)
                throw coded.failedPrecondition(
                  "studio_this_curriculum_is_archived",
                  "This curriculum is archived",
                );
              if (req.version === undefined || req.version !== row.version)
                throw coded.aborted(
                  "studio_curriculum_changed_since_you_opened_it_reload",
                  "The curriculum changed since you opened it — reload and try again",
                );
              Object.assign(row, fields, { version: row.version + 1 });
              c = row;
            } else {
              c = em.create(CurriculumRow, {
                id: newPublicId("curriculum"),
                tenantId: a.tenantID as never,
                ...fields,
                version: 1,
                archivedAt: null,
              });
              created = true;
            }
            await em.flush();
            return { view: view(a, c, await libraryFor(em, a, [c])), created };
          });
          await recordAudit(a, a.tenantID, {
            action: out.created ? "curriculum.created" : "curriculum.updated",
            scopePath: rootOf(a),
            target: { type: "curriculum", id: out.view.id, label: out.view.title },
            changes: [
              { field: "status", after: out.view.status, class: "public" },
              { field: "units", after: out.view.units, class: "public" },
              { field: "version", after: out.view.version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.view.id, out.created ? "create" : "update");
          return out.view;
        },
      );
    }),
);

/** Archive a curriculum (kept for the record; plans made from it stay). Idempotent. */
export const archiveStudioCurriculum = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/studio/curricula/:id/archive",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<CurriculumViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      if (!isAcademyEditor(a))
        throw coded.permissionDenied(
          "studio_only_academy_editors_can_change_curricula",
          "Only academy editors can change curricula",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveStudioCurriculum",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const c = await em.findOne(CurriculumRow, { id: req.id as never });
            if (!c) throw coded.notFound("studio_curriculum_not_found", "curriculum not found");
            const was = !!c.archivedAt;
            if (!was) {
              c.archivedAt = new Date();
              c.version += 1;
              await em.flush();
            }
            return { view: view(a, c, await libraryFor(em, a, [c])), was };
          });
          if (!out.was) {
            await recordAudit(a, a.tenantID, {
              action: "curriculum.archived",
              scopePath: rootOf(a),
              target: { type: "curriculum", id: out.view.id, label: out.view.title },
              idempotencyKey: req.idempotencyKey,
            });
            await changed(a, out.view.id, "archive");
          }
          return out.view;
        },
      );
    }),
);

interface PlanFromUnitRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  unitId: string;
  /** The team the plan is for (`studio.team.edit`); null = a personal plan. */
  teamId: string | null;
  /** Defaults to "<curriculum> · <unit>". */
  title?: string;
}

/**
 * Turn one unit into a session plan: a block per drill in the unit's order, each in the phase
 * its category belongs to. The plan is an ordinary plan from then on (edit, attach to a session).
 */
export const planFromCurriculumUnit = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/studio/curricula/:id/units/:unitId/plan",
  },
  async (req: PlanFromUnitRequest): Promise<StudioPlanViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "planFromCurriculumUnit",
          key: req.idempotencyKey,
        },
        async () => {
          const t = req.teamId ? await teamOr404(a, req.teamId) : null;
          if (t && !canEditTeam(a, t))
            throw coded.permissionDenied(
              "studio_you_cannot_plan_for_this_team",
              "you can't plan for this team",
            );
          const orm = await getOrm();
          const p = await withTenant(orm, a, async (em) => {
            const c = await em.findOne(CurriculumRow, { id: req.id as never, archivedAt: null });
            if (!c || (c.status !== "published" && !isAcademyEditor(a)))
              throw coded.notFound("studio_curriculum_not_found", "curriculum not found");
            if (t && t.sportKey !== c.sportKey)
              throw coded.invalidArgument(
                "studio_plan_s_sport_must_match",
                "the plan's sport must match the team's",
              );
            const unit = contentOf(c).units.find((u) => u.id === req.unitId);
            if (!unit) throw coded.notFound("studio_unit_not_found", "unit not found");
            const content = planFromUnit(unit, await libraryFor(em, a, [c]));
            if (!content.blocks.length)
              throw coded.failedPrecondition(
                "studio_none_of_this_unit_drills_is_in",
                "None of this unit's drills is in the library",
              );
            const parsed = PlanContentSchema.safeParse(content);
            if (!parsed.success)
              throw coded.invalidArgument(
                "studio_curricula_invalid_input",
                parsed.error.issues[0]?.message ?? "the plan isn't valid",
              );
            const title = (req.title?.trim() || `${c.title} · ${unit.title}`).slice(0, 80);
            if (title.length < 2)
              throw coded.invalidArgument("studio_give_plan_title", "give the plan a title");
            const row = em.create(PlanRow, {
              id: newPublicId("sessionPlan"),
              tenantId: a.tenantID as never,
              teamId: t?.id ?? null,
              scopePath: t?.scopePath ?? null,
              title,
              sportKey: c.sportKey,
              eventId: null,
              ownerUserId: a.userID as never,
              content: contentAs<Record<string, unknown>>(parsed.data),
              version: 1,
              updatedAt: new Date(),
              archivedAt: null,
            });
            await em.flush();
            return { row, curriculum: c.title, unit: unit.title };
          });
          await recordAudit(a, a.tenantID, {
            action: "session_plan.saved",
            scopePath: p.row.scopePath ?? rootOf(a),
            target: { type: "session_plan", id: p.row.id, label: p.row.title },
            changes: [
              { field: "curriculum", after: req.id, class: "public" },
              { field: "unit", after: req.unitId, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return planView(a, p.row, t, null);
        },
      );
    }),
);
