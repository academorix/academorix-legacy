import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  PLAN_SHARE_NOTE_MAX,
  PlanContentSchema,
  planShareMessage,
  prunePlanGroups,
  type PlanContent,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { messaging, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { PlanRow, type Plan } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  canEditItem,
  canReadItem,
  planSquad,
  requireStaff,
  teams,
  type TeamInfo,
} from "../../boards/services/shared.service";
import { gate } from "../functions/gate.function";

/*
 * A session plan's people (row 26): the team's coaches and the plan's squad groups with their
 * coach and players, and "Send to assistant coaches". No new store: coaches (name, title, role,
 * login) and players' short names come from Schedule's team read (its copy of the team profile and
 * roster), per request; the plan keeps only staff and athlete ids. The send goes through Messages'
 * own API as the caller, so its rules (who may message whom, the academy's switch, retention)
 * apply unchanged; the message counts each group's players and never names a child.
 */

export interface StudioPlanCoachWire {
  staffId: string;
  /** Their login, when they have one (only they can be sent the plan). */
  userId: string | null;
  name: string;
  /** "Head coach", "Assistant coach" … as the academy titles them. */
  title: string;
  /** head_coach | coach | assistant */
  role: string;
  /** The caller. */
  you: boolean;
}

export interface StudioPlanGroupViewWire {
  id: string;
  name: string;
  coach: { staffId: string; name: string } | null;
  /** The roster's short names ("Adam H."); a player who left the team is left out. */
  players: { athleteId: string; label: string }[];
}

export interface StudioPlanStaffWire {
  planId: string;
  coaches: StudioPlanCoachWire[];
  groups: StudioPlanGroupViewWire[];
  /** The plan has a team and the caller can edit it: "Send to assistant coaches" shows. */
  canSend: boolean;
}

interface Coach {
  staffId: string;
  userId: string | null;
  name: string;
  title: string;
  role: string;
}

/**
 * The plan as the caller may read it, with its team (null for a personal plan). Its groups leave
 * out a player who left the team and a coach who no longer coaches it, as the plan view does, so
 * the staff view and the message to coaches never name or count a leaver.
 */
async function readablePlan(
  a: ReturnType<typeof tenantCaller>,
  id: string,
): Promise<{ p: Plan; content: PlanContent; team: TeamInfo | null }> {
  const orm = await getOrm();
  const p = await withTenant(orm, a, (em) =>
    em.findOne(PlanRow, {
      id: toPublicId("sessionPlan", fromPublicId("sessionPlan", id)),
      archivedAt: null,
    }),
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
  const parsed = PlanContentSchema.safeParse(p.content);
  const team = p.teamId ? ((await teams()).get(p.teamId) ?? null) : null;
  if (!parsed.success) return { p, content: { objectives: "", blocks: [] }, team };
  const { groups, ...rest } = parsed.data;
  const content: PlanContent = groups
    ? { ...rest, groups: prunePlanGroups(groups, planSquad(team)) }
    : rest;
  return { p, content, team };
}

/** The team's coaches (Schedule's copy of the team profile), never stored here. */
const coachesOf = (team: TeamInfo | null): Coach[] =>
  (team?.coaches ?? []).map((c) => ({
    staffId: c.staffId,
    userId: c.userId,
    name: c.name,
    title: c.title,
    role: c.role,
  }));

const canEditPlan = (a: AuthData, p: Plan) =>
  canEditItem(a, {
    teamId: p.teamId ?? null,
    scopePath: p.scopePath ?? null,
    ownerUserId: p.ownerUserId,
  });

/** GET a plan's coaches and squad groups (names read per request). The plan's readers. */
export const studioPlanStaff = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/plans/:id/staff" },
  async (q: { id: string }): Promise<StudioPlanStaffWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const { p, content, team } = await readablePlan(a, q.id);
      const coaches = coachesOf(team);
      const coachName = new Map(coaches.map((c) => [c.staffId, c.name]));
      const label = new Map(
        (team?.roster ?? []).map((r) => [r.athleteId, `${r.firstName} ${r.lastName.charAt(0)}.`]),
      );
      return {
        planId: p.id,
        coaches: coaches.map((c) => ({ ...c, you: c.userId === a.userID })),
        groups: (content.groups ?? []).map((g) => {
          const name = g.coachStaffId ? coachName.get(g.coachStaffId) : undefined;
          return {
            id: g.id,
            name: g.name,
            coach: g.coachStaffId && name ? { staffId: g.coachStaffId, name } : null,
            players: g.athleteIds.flatMap((athleteId) => {
              const l = label.get(athleteId);
              return l ? [{ athleteId, label: l }] : [];
            }),
          };
        }),
        canSend: !!team && canEditPlan(a, p),
      };
    }),
);

/** "Tue, 25 Nov, 17:00" in the academy's time zone, for the message; null with no session. */
async function sessionLine(eventId: string | null | undefined): Promise<string | null> {
  if (!eventId) return null;
  try {
    const s = await scheduling.sessionInfo({ eventId });
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: s.timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(s.event.startsAt));
  } catch {
    // A session that is gone leaves the plan's title on its own.
    return null;
  }
}

/**
 * Send the plan to the team's other coaches through Messages: one conversation (a direct one for
 * a single coach, a group for more) started as the caller. `staffIds` picks some of them; left
 * out, every other coach of the team with a login gets it. The plan's editors only.
 */
export const sendStudioPlanToCoaches = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/studio/plans/:id/send-to-coaches",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    staffIds?: string[];
    /** A line for the coaches ("Bring the bibs"); ≤ 500 characters. */
    note?: string;
  }): Promise<{ threadId: string; sentTo: number }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      requireStaff(a);
      const note = (req.note ?? "").trim();
      if (note.length > PLAN_SHARE_NOTE_MAX)
        throw coded.invalidArgument(
          "studio_plan_note_too_long",
          `Keep the note to ${PLAN_SHARE_NOTE_MAX} characters`,
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendStudioPlanToCoaches",
          key: req.idempotencyKey,
        },
        async () => {
          const { p, content, team } = await readablePlan(a, req.id);
          if (!canEditPlan(a, p))
            throw coded.permissionDenied(
              "studio_you_cannot_edit_this_plan",
              "you can't edit this plan",
            );
          if (!team)
            throw coded.failedPrecondition(
              "studio_plan_has_no_team_to_send_to",
              "Choose the plan's team first: its coaches get the plan",
            );
          const coaches = coachesOf(team);
          const others = coaches.filter((c) => c.userId && c.userId !== a.userID);
          const picked = req.staffIds?.length ? new Set(req.staffIds) : null;
          if (picked && [...picked].some((id) => !others.some((c) => c.staffId === id)))
            throw coded.invalidArgument(
              "studio_plan_send_to_team_coaches_only",
              "Send the plan to this team's other coaches only",
            );
          const to = others.filter((c) => !picked || picked.has(c.staffId));
          const userIds = [...new Set(to.flatMap((c) => (c.userId ? [c.userId] : [])))];
          if (!userIds.length)
            throw coded.failedPrecondition(
              "studio_plan_no_other_coaches",
              "This team has no other coach with a login to send the plan to",
            );
          const names = new Map(coaches.map((c) => [c.staffId, c.name]));
          const m = planShareMessage(
            { title: p.title, ...content },
            {
              session: await sessionLine(p.eventId),
              note,
              coachName: (id) => names.get(id) ?? null,
              link: `/studio/plans/${p.id}`,
            },
          );
          const key = `studio-plan-send:${req.idempotencyKey}`;
          const thread =
            userIds.length === 1
              ? await messaging.startThread({
                  idempotencyKey: key,
                  subject: m.subject,
                  userIds,
                  body: m.body,
                })
              : await messaging.startGroup({
                  idempotencyKey: key,
                  subject: m.subject,
                  userIds,
                  body: m.body,
                });
          await recordAudit(a, a.tenantID, {
            action: "session_plan.sent_to_coaches",
            scopePath: p.scopePath ?? a.grantedPaths[0] ?? "root",
            target: { type: "session_plan", id: p.id, label: p.title },
            changes: [
              { field: "recipients", after: userIds.length, class: "public" },
              { field: "thread", after: thread.id, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { threadId: thread.id, sentTo: userIds.length };
        },
      );
    }),
);
