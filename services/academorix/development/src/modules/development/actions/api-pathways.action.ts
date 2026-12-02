import {
  ageOn,
  evaluatePromotion,
  isPerformanceTestKey,
  overallRating,
  PERFORMANCE_TESTS,
  validatePathway,
  type PathwayStage,
  type SportKey,
} from "@academorix/domain";
import { newPublicId, uuidv7, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { people } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  CardRow,
  DevEnrollmentRow,
  DevMarkRow,
  PathwayRow,
  PromotionRow,
  RecommendationRow,
  TestResultRow,
  type PathwayRec,
} from "../../../database/entities/entities";
import {
  DAY,
  athletesById,
  canOnTeam,
  isStaffView,
  mayHave,
  monthsSince,
  nameOf,
  loadNormOverrides,
  normOf,
  teamRef,
  teamsById,
  type Caller,
  type Em,
} from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type {
  PathwayBoardWire,
  PathwayStageWire,
  PathwayViewWire,
  PromotionCandidateWire,
} from "../functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../functions/gate.function";

const canManage = (a: Caller) => mayHave(a, "development.pathways.manage");

function requireReader(a: Caller) {
  if (!isStaffView(a))
    throw coded.permissionDenied(
      "development_pathways_are_for_academy_staff",
      "Pathways are for academy staff",
    );
}

async function pathwayOr404(em: Em, id: string): Promise<PathwayRec> {
  const p = await em.findOne(PathwayRow, { id: id as never });
  if (!p) throw coded.notFound("development_pathway_not_found", "pathway not found");
  return p;
}

async function pathwayView(em: Em, a: Caller, p: PathwayRec): Promise<PathwayViewWire> {
  const teams = await teamsById(
    em,
    p.stages.flatMap((s) => s.teamIds),
  );
  const ens = await em.find(
    DevEnrollmentRow,
    { teamId: { $in: [...teams.keys()] as never[] }, endedOn: null },
    { filters: { scope: false } },
  );
  return {
    id: p.id,
    name: p.name,
    sportKey: p.sportKey,
    updatedAt: p.updatedAt.toISOString(),
    stages: p.stages.map((s) => ({
      key: s.key,
      label: s.label,
      teamIds: [...s.teamIds],
      criteria: { ...s.criteria, tests: s.criteria.tests?.map((t) => ({ ...t })) },
      teams: s.teamIds.flatMap((id) => {
        const t = teams.get(id);
        return t ? [teamRef(t)] : [];
      }),
      athleteCount: ens.filter((e) => s.teamIds.includes(e.teamId as never)).length,
    })),
    canManage: canManage(a),
  };
}

async function board(em: Em, a: Caller, p: PathwayRec): Promise<PathwayBoardWire> {
  const view = await pathwayView(em, a, p);
  const teams = await teamsById(
    em,
    p.stages.flatMap((s) => s.teamIds),
  );
  const ens = await em.find(
    DevEnrollmentRow,
    { teamId: { $in: [...teams.keys()] as never[] }, endedOn: null },
    { filters: { scope: false } },
  );
  const athleteIds = ens.map((e) => e.athleteId as string);
  const athletes = await athletesById(em, athleteIds);
  const norms = await loadNormOverrides(em);
  const recs = new Set(
    (await em.find(RecommendationRow, { pathwayId: p.id as never })).map(
      (r) => r.athleteId as string,
    ),
  );
  const cards = athleteIds.length
    ? await em.find(CardRow, { enrollmentId: { $in: ens.map((e) => e.id) as never[] } })
    : [];
  const results = athleteIds.length
    ? await em.find(
        TestResultRow,
        { athleteId: { $in: athleteIds as never[] } },
        { orderBy: { recordedAt: "asc" } },
      )
    : [];
  const since = new Date(Date.now() - 90 * DAY);
  const marks = athleteIds.length
    ? await em.find(DevMarkRow, { athleteId: { $in: athleteIds as never[] }, at: { $gte: since } })
    : [];
  const promotions = athleteIds.length
    ? await em.find(PromotionRow, { athleteId: { $in: athleteIds as never[] } })
    : [];
  const candidates: PromotionCandidateWire[] = [];
  p.stages.forEach((stage, i) => {
    const next = p.stages[i + 1];
    if (!next) return;
    for (const e of ens.filter((x) => stage.teamIds.includes(x.teamId as never))) {
      const athlete = athletes.get(e.athleteId);
      const team = teams.get(e.teamId);
      if (!athlete || !team || athlete.status !== "active") continue;
      const percentiles: Record<string, number | null> = {};
      for (const r of results.filter((x) => x.athleteId === athlete.id))
        percentiles[r.testKey] =
          normOf(athlete, r.testKey, r.value, r.recordedAt, norms)?.percentile ?? null;
      const mine = marks.filter((m) => m.athleteId === athlete.id);
      const card = cards.find((c) => c.enrollmentId === e.id);
      const recommended = recs.has(athlete.id);
      candidates.push({
        athleteId: athlete.id,
        athleteName: nameOf(athlete),
        age: ageOn(athlete.dateOfBirth),
        team: teamRef(team),
        enrollmentId: e.id,
        fromStage: { key: stage.key, label: stage.label },
        toStage: {
          key: next.key,
          label: next.label,
          teams: next.teamIds.flatMap((id) => {
            const t = teams.get(id);
            return t ? [teamRef(t)] : [];
          }),
        },
        evaluation: evaluatePromotion(
          stage.criteria,
          {
            age: ageOn(athlete.dateOfBirth),
            attendancePct: mine.length
              ? Math.round((mine.filter((m) => m.attended).length / mine.length) * 100)
              : null,
            monthsInStage: monthsSince(e.startedOn),
            percentiles,
            overall: card ? overallRating(e.sportKey as SportKey, card.values) : null,
            recommended,
          },
          (k) => (isPerformanceTestKey(k) ? PERFORMANCE_TESTS[k].label : k),
        ),
        recommended,
        pendingTransfer: promotions.some((x) => x.enrollmentId === e.id),
      });
    }
  });
  candidates.sort(
    (x, y) =>
      Number(y.evaluation.eligible) - Number(x.evaluation.eligible) ||
      y.evaluation.metCount - x.evaluation.metCount ||
      x.athleteName.localeCompare(y.athleteName),
  );
  return { pathway: view, candidates, canPromote: canManage(a) };
}

// --- endpoints ----------------------------------------------------------------------------------

export const pathways = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/development/pathways" },
  async (): Promise<{ pathways: PathwayViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      requireReader(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = await em.find(PathwayRow, {}, { orderBy: { name: "asc" } });
        const out: PathwayViewWire[] = [];
        for (const p of rows) out.push(await pathwayView(em, a, p));
        return { pathways: out };
      });
    }),
);

/** Input checks of `pathwayBoard`: the generated wrapper runs them after the permission check. */
export function preparePathwayBoard(a: ActionContext["a"], _req: { id: string }) {
  requireReader(a);
}

/** The body of `pathwayBoard`: the generated wrapper does the session, the permission, the transaction. */
export async function pathwayBoardHandler(
  { a, em }: ActionContext,
  req: { id: string },
  _prepared: ReturnType<typeof preparePathwayBoard>,
): Promise<PathwayBoardWire> {
  const { id } = req;
  return board(em, a, await pathwayOr404(em, id));
}

interface SavePathwayRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  name: string;
  sportKey: string;
  stages: PathwayStageWire[];
}

export const savePathway = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/development/pathways" },
  async (req: SavePathwayRequest): Promise<PathwayViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      if (!canManage(a))
        throw coded.permissionDenied(
          "development_only_owners_admins_and_branch_managers_can_3",
          "Only owners, admins and branch managers can edit pathways",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "savePathway",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const stages = req.stages.map((s) => ({
              ...s,
              label: s.label.trim(),
            })) as unknown as PathwayStage[];
            const errors = validatePathway({ name: req.name, stages });
            const teams = await teamsById(
              em,
              stages.flatMap((s) => s.teamIds),
            );
            for (const s of stages)
              for (const t of s.teamIds) {
                const team = teams.get(t);
                if (!team) errors.push("A stage names a team that doesn't exist");
                else if (team.sportKey !== req.sportKey)
                  errors.push(`${team.name} plays another sport`);
              }
            if (errors.length)
              throw coded.invalidArgument("development_api_pathways_invalid_input", errors[0]!);
            let p = req.id ? await pathwayOr404(em, req.id) : null;
            if (p) {
              p.name = req.name.trim();
              p.sportKey = req.sportKey;
              p.stages = stages;
              p.updatedAt = new Date();
            } else
              p = em.create(PathwayRow, {
                id: newPublicId("pathway"),
                tenantId: a.tenantID as never,
                name: req.name.trim(),
                sportKey: req.sportKey,
                stages,
                updatedAt: new Date(),
              });
            await em.flush();
            return pathwayView(em, a, p);
          });
          await recordAudit(a, a.tenantID, {
            action: "pathway.saved",
            scopePath: rootOf(a),
            target: { type: "pathway", id: out.id, label: out.name },
            idempotencyKey: req.idempotencyKey,
          });
          const op = req.id ? "update" : "create";
          await announce(
            recordChanged.publish(recordChange(a.tenantID, rootOf(a), "pathway", out.id, op)),
          );
          return out;
        },
      );
    }),
);

/** The caller's top granted path (audit scope for tenant-level records). */
export const rootOf = (a: Caller) =>
  [...a.grantedPaths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "";

interface RecommendRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  pathwayId: string;
  athleteId: string;
  recommended: boolean;
}

/** A coach of the athlete's team (or a pathway manager) recommends a promotion. */
export const recommendForPromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/pathways/:pathwayId/recommendations",
  },
  async (req: RecommendRequest): Promise<PathwayBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      requireReader(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recommendForPromotion",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          return withTenant(orm, a, async (em) => {
            const p = await pathwayOr404(em, req.pathwayId);
            const ens = await em.find(
              DevEnrollmentRow,
              { athleteId: req.athleteId as never, endedOn: null },
              { filters: { scope: false } },
            );
            if (!ens.length)
              throw coded.notFound("development_athlete_not_found", "athlete not found");
            const teams = await teamsById(
              em,
              ens.map((e) => e.teamId),
            );
            const coaches = [...teams.values()].some((t) =>
              canOnTeam(a, "development.tests.record", t),
            );
            if (!coaches && !canManage(a))
              throw coded.permissionDenied(
                "development_only_athlete_s_coaches_can_recommend",
                "Only the athlete's coaches can recommend a promotion",
              );
            const existing = await em.findOne(RecommendationRow, {
              pathwayId: p.id as never,
              athleteId: req.athleteId as never,
            });
            if (req.recommended && !existing)
              em.create(RecommendationRow, {
                pathwayId: p.id,
                athleteId: req.athleteId as never,
                tenantId: a.tenantID as never,
                recommendedBy: a.userID as never,
                at: new Date(),
              });
            if (!req.recommended && existing) em.remove(existing);
            await em.flush();
            return board(em, a, p);
          });
        },
      );
    }),
);

interface PromoteRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  pathwayId: string;
  athleteId: string;
  toTeamId: string;
  effectiveOn: string;
  overrideReason?: string;
}

/**
 * Opens a team transfer into the next stage through people's API (approved in Athletes →
 * Transfers). Unmet criteria need an override reason; one open promotion per placement.
 */
export const promoteAthlete = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/pathways/:pathwayId/promotions",
  },
  async (req: PromoteRequest): Promise<PathwayBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pathways", a.tenantID);
      if (!canManage(a))
        throw coded.permissionDenied(
          "development_only_owners_admins_and_branch_managers_can_4",
          "Only owners, admins and branch managers can promote",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "promoteAthlete",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const plan = await withTenant(orm, a, async (em) => {
            const p = await pathwayOr404(em, req.pathwayId);
            const c = (await board(em, a, p)).candidates.find((x) => x.athleteId === req.athleteId);
            if (!c)
              throw coded.notFound(
                "development_this_athlete_is_not_in_stage",
                "This athlete isn't in a stage that can be promoted",
              );
            if (c.pendingTransfer)
              throw coded.failedPrecondition(
                "development_transfer_for_this_athlete_is_already",
                "A transfer for this athlete is already open",
              );
            if (!c.toStage.teams.some((t) => t.id === req.toTeamId))
              throw coded.invalidArgument(
                "development_pick_team",
                `Pick a team in ${c.toStage.label}`,
              );
            const unmet = c.evaluation.checks.filter((x) => x.met !== true);
            if (unmet.length && !req.overrideReason?.trim())
              throw coded.failedPrecondition(
                "development_criteria_not_met",
                `Criteria not met (${unmet.map((x) => x.label).join(", ")}) — give a reason to promote anyway`,
              );
            const reason = `Pathway promotion: ${c.fromStage.label} → ${c.toStage.label}${
              req.overrideReason?.trim() ? ` (override: ${req.overrideReason.trim()})` : ""
            }`;
            return { c, reason, scopePath: rootOf(a) };
          });
          const transfer = await people.requestTransfer({
            idempotencyKey: `promote-${req.idempotencyKey}`,
            enrollmentId: plan.c.enrollmentId,
            toTeamId: req.toTeamId,
            effectiveOn: req.effectiveOn,
            reason: plan.reason,
          });
          const out = await withTenant(orm, a, async (em) => {
            em.create(PromotionRow, {
              id: uuidv7(),
              tenantId: a.tenantID as never,
              pathwayId: req.pathwayId as never,
              athleteId: req.athleteId as never,
              enrollmentId: plan.c.enrollmentId as never,
              toTeamId: req.toTeamId as never,
              transferId: transfer.id,
              overrideReason: req.overrideReason?.trim() || null,
              createdBy: a.userID as never,
              createdAt: new Date(),
            });
            await em.flush();
            return board(em, a, await pathwayOr404(em, req.pathwayId));
          });
          await recordAudit(a, a.tenantID, {
            action: "athlete.promoted",
            scopePath: plan.scopePath,
            target: {
              type: "athlete",
              id: plan.c.athleteId,
              label: plan.c.athleteName,
              athleteId: plan.c.athleteId,
            },
            changes: [
              {
                field: "stage",
                before: plan.c.fromStage.label,
                after: plan.c.toStage.label,
                class: "internal",
              },
            ],
            reason: plan.reason,
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);
