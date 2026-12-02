import {
  PlanContentSchema,
  planGroupProblem,
  planPruneNote,
  prunedFromPlanGroups,
  prunePlanGroups,
  withPlanChangeNote,
  type PlanChangeNote,
  type PlanContent,
  type PlanGroupsPruned,
  type PlanSquad,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people, scheduling, tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../studio/functions/audit-publish.function";
import { publishRecordChanged } from "../../boards/functions/record-changed.function";
import { idempotencyStore } from "../../../infra/cache";
import { PlanRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  canEditItem,
  canEditTeam,
  canReadItem,
  checkVersion,
  planSquad,
  planSummary,
  planView,
  requireStaff,
  sessionRef,
  teamOr404,
  teams,
  contentAs,
} from "../../boards/services/shared.service";
import type {
  PlanBlockWire,
  PlanGroupWire,
  StudioPlanSummaryWire,
  StudioPlanViewWire,
} from "../../studio/functions/wire.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../../studio/functions/gate.function";

/** Input checks of `studioPlans`: the generated wrapper runs them after the permission check. */
export async function prepareStudioPlans(a: ActionContext["a"], _q: { teamId?: Query<"teamId"> }) {
  requireStaff(a);
  const all = await teams();
  return { all };
}

/** The body of `studioPlans`: the generated wrapper does the session, the permission, the transaction. */
export async function studioPlansHandler(
  { a, em }: ActionContext,
  q: { teamId?: Query<"teamId"> },
  { all }: Awaited<ReturnType<typeof prepareStudioPlans>>,
): Promise<{ plans: StudioPlanSummaryWire[] }> {
  const rows = await em.find(
    PlanRow,
    { archivedAt: null, ...(q.teamId ? { teamId: q.teamId } : {}) },
    { orderBy: { updatedAt: "desc" }, limit: 200 },
  );
  const readable = rows.filter((p) =>
    canReadItem(a, {
      teamId: p.teamId ?? null,
      scopePath: p.scopePath ?? null,
      ownerUserId: p.ownerUserId,
    }),
  );
  // One batched read for the attached sessions' start times (never one call per plan).
  const eventIds = [...new Set(readable.flatMap((p) => (p.eventId ? [p.eventId] : [])))];
  const starts = new Map<string, string>();
  if (eventIds.length) {
    try {
      for (const s of (await scheduling.sessionsInfo({ eventIds })).sessions)
        starts.set(s.event.id as string, s.event.startsAt);
    } catch (e) {
      // A session read that fails leaves the plans undated, as a gone session does; it is
      // logged (a code, never a name) so an empty season view is not mistaken for no plans.
      warn("studio plans: session times unavailable", {
        code: e instanceof Error ? e.name : "unknown",
        plans: eventIds.length,
      });
    }
  }
  return {
    plans: readable.map((p) =>
      planSummary(
        p,
        p.teamId ? (all.get(p.teamId) ?? null) : null,
        p.eventId ? (starts.get(p.eventId) ?? null) : null,
      ),
    ),
  };
}

/** One plan, with its attached session. */
export const studioPlan = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/plans/:id" },
  async (q: { id: string }): Promise<StudioPlanViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const orm = await getOrm();
      const p = await withTenant(orm, a, (em) =>
        em.findOne(PlanRow, { id: q.id as never, archivedAt: null }),
      );
      if (
        !p ||
        !canReadItem(a, {
          teamId: p.teamId ?? null,
          scopePath: p.scopePath ?? null,
          ownerUserId: p.ownerUserId,
        })
      )
        throw coded.notFound("studio_session_plan_not_found", "session plan not found");
      const t = p.teamId ? ((await teams()).get(p.teamId) ?? null) : null;
      return planView(a, p, t, await sessionRef(p.eventId));
    }),
);

interface SavePlanRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  title: string;
  sportKey: string;
  teamId: string | null;
  objectives: string;
  blocks: PlanBlockWire[];
  /**
   * Squad groups and their coaches (row 26), checked strictly against the team. Left out on an
   * update, the plan keeps the groups it has (an editor that doesn't show groups never drops them)
   * unless it moves to another team; kept groups lose a player who has left the roster and a coach
   * who no longer coaches the team, so a save is never refused for a change made elsewhere.
   */
  groups?: PlanGroupWire[];
  version?: number;
}

/** A plan's groups checked against its team (players on the roster, coaches of the team). */
function checkGroups(c: PlanContent, squad: PlanSquad | null) {
  const problem = planGroupProblem(c, squad);
  if (problem) throw coded.invalidArgument("studio_plan_groups_invalid", problem);
}

/**
 * Names for the people a save pruned, read at save time: Schedule's team read across the academy
 * first (a player who moved squad, a coach reassigned to another team: the roster's short name,
 * the coach's name), then People's athlete names and the academy's staff directory for anyone no
 * team holds now. A read that fails leaves that person unnamed ("a player" / "a coach"); the ids
 * are kept either way. The names go into the plan's change note only.
 */
async function prunedNames(pruned: PlanGroupsPruned): Promise<{
  player: (id: string) => string | null;
  coach: (id: string) => string | null;
}> {
  const players = new Map<string, string>();
  const coaches = new Map<string, string>();
  const wantPlayers = new Set(pruned.athleteIds);
  const wantCoaches = new Set(pruned.coachStaffIds);
  try {
    for (const t of (await teams()).values()) {
      for (const r of t.roster)
        if (wantPlayers.has(r.athleteId) && !players.has(r.athleteId))
          players.set(r.athleteId, `${r.firstName} ${r.lastName.charAt(0)}.`);
      for (const c of t.coaches)
        if (wantCoaches.has(c.staffId) && !coaches.has(c.staffId)) coaches.set(c.staffId, c.name);
    }
  } catch (e) {
    warn("studio plan note: team read unavailable", {
      code: e instanceof Error ? e.name : "unknown",
    });
  }
  const unnamedPlayers = pruned.athleteIds.filter((id) => !players.has(id));
  if (unnamedPlayers.length) {
    try {
      for (const x of (await people.athleteSummaries({ ids: unnamedPlayers })).athletes)
        players.set(x.id, `${x.firstName} ${x.lastName.charAt(0)}.`);
    } catch (e) {
      warn("studio plan note: athlete names unavailable", {
        code: e instanceof Error ? e.name : "unknown",
        players: unnamedPlayers.length,
      });
    }
  }
  if (pruned.coachStaffIds.some((id) => !coaches.has(id))) {
    try {
      for (const x of (await tenancy.staffDirectory()).staff)
        if (wantCoaches.has(x.staffId) && !coaches.has(x.staffId)) coaches.set(x.staffId, x.name);
    } catch (e) {
      warn("studio plan note: staff names unavailable", {
        code: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  return {
    player: (id) => players.get(id) ?? null,
    coach: (id) => coaches.get(id) ?? null,
  };
}

/** Create or update a plan (optimistic lock). Attaching to a session is `attachToSession`. */
export const saveStudioPlan = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/studio/plans" },
  async (req: SavePlanRequest): Promise<StudioPlanViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const title = req.title.trim();
      if (title.length < 2 || title.length > 80)
        throw coded.invalidArgument("studio_give_plan_title", "give the plan a title");
      const parsed = PlanContentSchema.safeParse({
        objectives: req.objectives,
        blocks: req.blocks,
        ...(req.groups ? { groups: req.groups } : {}),
      });
      if (!parsed.success)
        throw coded.invalidArgument(
          "studio_plans_invalid_input",
          parsed.error.issues[0]?.message ?? "the plan isn't valid",
        );
      if (new Set(parsed.data.blocks.map((b) => b.id)).size !== parsed.data.blocks.length)
        throw coded.invalidArgument("studio_two_blocks_share_id", "two blocks share an id");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveStudioPlan",
          key: req.idempotencyKey,
        },
        async () => {
          const t = req.teamId ? await teamOr404(a, req.teamId) : null;
          if (t && t.sportKey !== req.sportKey)
            throw coded.invalidArgument(
              "studio_plan_s_sport_must_match",
              "the plan's sport must match the team's",
            );
          const orm = await getOrm();
          const now = new Date();
          const { p, note } = await withTenant(orm, a, async (em) => {
            if (req.id) {
              const plan = await em.findOne(PlanRow, { id: req.id as never, archivedAt: null });
              if (
                !plan ||
                !canReadItem(a, {
                  teamId: plan.teamId ?? null,
                  scopePath: plan.scopePath ?? null,
                  ownerUserId: plan.ownerUserId,
                })
              )
                throw coded.notFound("studio_session_plan_not_found", "session plan not found");
              if (
                !canEditItem(a, {
                  teamId: plan.teamId ?? null,
                  scopePath: plan.scopePath ?? null,
                  ownerUserId: plan.ownerUserId,
                })
              )
                throw coded.permissionDenied(
                  "studio_you_cannot_edit_this_plan",
                  "you can't edit this plan",
                );
              if (t && !canEditTeam(a, t))
                throw coded.permissionDenied(
                  "studio_you_cannot_move_plan",
                  "you can't move a plan to that team",
                );
              if (plan.eventId && (t?.id ?? null) !== (plan.teamId ?? null))
                throw coded.failedPrecondition(
                  "studio_detach_plan_from_its_session_before",
                  "detach the plan from its session before changing team",
                );
              checkVersion(plan, req.version, "plan");
              const stored = PlanContentSchema.safeParse(plan.content);
              const sameTeam = (t?.id ?? null) === (plan.teamId ?? null);
              const squad = planSquad(t);
              // Sent groups are checked as sent; kept ones drop whoever has left since they were
              // saved (a player off the roster, a coach no longer on the team) rather than refuse,
              // and the plan's change notes say who went (names read now, ids alongside).
              const kept =
                !req.groups && sameTeam && stored.success ? stored.data.groups : undefined;
              const groups = kept ? prunePlanGroups(kept, squad) : undefined;
              const content: PlanContent = groups ? { ...parsed.data, groups } : parsed.data;
              checkGroups(content, squad);
              const pruned = kept && groups ? prunedFromPlanGroups(kept, groups) : null;
              const n: PlanChangeNote | null =
                pruned && (pruned.athleteIds.length || pruned.coachStaffIds.length)
                  ? planPruneNote(pruned, await prunedNames(pruned), now.toISOString())
                  : null;
              Object.assign(plan, {
                title,
                sportKey: req.sportKey,
                teamId: t?.id ?? null,
                scopePath: t?.scopePath ?? null,
                content,
                ...(n ? { changeNotes: withPlanChangeNote(plan.changeNotes, n) } : {}),
                version: plan.version + 1,
                updatedAt: now,
              });
              await em.flush();
              return { p: plan, note: n };
            }
            if (t && !canEditTeam(a, t))
              throw coded.permissionDenied(
                "studio_you_cannot_plan_for_this_team",
                "you can't plan for this team",
              );
            checkGroups(parsed.data, planSquad(t));
            const plan = em.create(PlanRow, {
              id: newPublicId("sessionPlan"),
              tenantId: a.tenantID as never,
              teamId: t?.id ?? null,
              scopePath: t?.scopePath ?? null,
              title,
              sportKey: req.sportKey,
              eventId: null,
              ownerUserId: a.userID as never,
              content: contentAs<Record<string, unknown>>(parsed.data),
              changeNotes: null,
              version: 1,
              updatedAt: now,
              archivedAt: null,
            });
            await em.flush();
            return { p: plan, note: null };
          });
          await recordAudit(a, a.tenantID, {
            action: "session_plan.saved",
            scopePath: p.scopePath ?? a.grantedPaths[0] ?? "root",
            target: { type: "session_plan", id: p.id, label: p.title },
            // A pruning save records how many players and coaches went, never their names.
            changes: note
              ? [
                  { field: "version", after: p.version, class: "public" },
                  { field: "groups_players_removed", after: note.players.length, class: "public" },
                  { field: "groups_coaches_removed", after: note.coaches.length, class: "public" },
                ]
              : [{ field: "version", after: p.version, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          if (p.version > 1) await publishRecordChanged(a, "plan", p.id, p.version);
          return planView(a, p, t, await sessionRef(p.eventId));
        },
      );
    }),
);

/** Mirror an attachment onto the scheduling event (scheduling owns the field). */
export async function linkEvent(
  kind: "plan" | "lineup",
  id: string,
  from: string | null,
  to: string | null,
  teamId: string | null,
) {
  if (from && from !== to) await scheduling.setSessionStudio({ eventId: from, kind, id: null });
  if (to) await scheduling.setSessionStudio({ eventId: to, kind, id, teamId });
}
