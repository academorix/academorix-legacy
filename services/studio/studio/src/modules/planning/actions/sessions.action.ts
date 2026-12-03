import {
  athleteBoardView,
  lineupBoard,
  myRole as myRoleOf,
  type BoardContent,
  type Lineup,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { people, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { medicalStatusChanged } from "../../../../../../care/medical/src/infra/topics";
import { recordAudit } from "../../studio/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  BoardRow,
  DrillRow,
  LineupRow,
  MedicalRow,
  PlanRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { storedStatusNote } from "../../boards/functions/availability.function";
import { archiveFormation } from "./formations.action";
import { linkEvent } from "./plans.action";
import {
  canEditDrill,
  canEditItem,
  canEditTeam,
  canReadItem,
  canReadTeam,
  lineupSummary,
  planSummary,
  teamRef,
  teams,
  type TeamInfo,
  contentAs,
} from "../../boards/services/shared.service";
import type {
  BoardContentWire,
  MyRoleCardWire,
  MyRoleViewWire,
  SessionStudioWire,
} from "../../studio/functions/wire.function";
import { gate } from "../../studio/functions/gate.function";

/*
 * Archive (never delete), attach a plan / lineup to a session (scheduling holds the link),
 * what a session has attached, "My role" for athletes and guardians, and the medical status
 * read model (coach-safe words only).
 */

const itemRef = (x: {
  teamId?: string | null;
  scopePath?: string | null;
  ownerUserId: string;
}) => ({
  teamId: x.teamId ?? null,
  scopePath: x.scopePath ?? null,
  ownerUserId: x.ownerUserId,
});

/** Archive a board, drill, plan or lineup. A second call is not_found. */
export const archiveStudioItem = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/studio/items/:kind/:id/archive",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    id: string;
  }): Promise<{ archived: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      if (!["board", "drill", "plan", "lineup", "formation"].includes(req.kind))
        throw coded.invalidArgument(
          "studio_kind_is_board_drill_plan_lineup",
          "kind is board | drill | plan | lineup | formation",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archiveStudioItem",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            const id = req.id as never;
            if (req.kind === "board") {
              const b = await em.findOne(BoardRow, { id, archivedAt: null });
              if (!b || !canReadItem(a, itemRef(b)))
                throw coded.notFound("studio_board_not_found", "board not found");
              if (!canEditItem(a, itemRef(b)))
                throw coded.permissionDenied(
                  "studio_you_cannot_archive_this_board",
                  "you can't archive this board",
                );
              b.archivedAt = now;
              for (const d of await em.find(DrillRow, { boardId: b.id })) d.boardId = null;
              await em.flush();
              return { label: b.title, path: b.scopePath ?? null, event: null as string | null };
            }
            if (req.kind === "drill") {
              const d = await em.findOne(DrillRow, { id, archivedAt: null });
              if (!d) throw coded.notFound("studio_drill_not_found", "drill not found");
              if (!canEditDrill(a, d))
                throw coded.permissionDenied(
                  "studio_you_cannot_archive_this_drill",
                  "you can't archive this drill",
                );
              d.archivedAt = now;
              await em.flush();
              return { label: d.title, path: null, event: null };
            }
            if (req.kind === "formation") {
              const f = await archiveFormation(em, a, req.id, now);
              return { label: f.label, path: null, event: null };
            }
            if (req.kind === "plan") {
              const p = await em.findOne(PlanRow, { id, archivedAt: null });
              if (!p || !canReadItem(a, itemRef(p)))
                throw coded.notFound("studio_session_plan_not_found", "session plan not found");
              if (!canEditItem(a, itemRef(p)))
                throw coded.permissionDenied(
                  "studio_you_cannot_archive_this_plan",
                  "you can't archive this plan",
                );
              const event = p.eventId ?? null;
              p.archivedAt = now;
              p.eventId = null;
              await em.flush();
              return { label: p.title, path: p.scopePath ?? null, event };
            }
            const l = await em.findOne(LineupRow, { id, archivedAt: null });
            if (!l || !canReadItem(a, itemRef(l)))
              throw coded.notFound("studio_lineup_not_found", "lineup not found");
            if (!canEditItem(a, itemRef(l)))
              throw coded.permissionDenied(
                "studio_you_cannot_archive_this_lineup",
                "you can't archive this lineup",
              );
            const event = l.eventId ?? null;
            l.archivedAt = now;
            l.eventId = null;
            await em.flush();
            return { label: l.title, path: l.scopePath, event };
          });
          if (out.event && (req.kind === "plan" || req.kind === "lineup"))
            await linkEvent(req.kind, req.id, out.event, null, null);
          const type = (
            {
              board: "studio_board",
              drill: "drill",
              plan: "session_plan",
              lineup: "lineup",
              formation: "studio_formation",
            } as const
          )[req.kind as "board"];
          await recordAudit(a, a.tenantID, {
            action: `${type}.archived` as "studio_board.archived",
            scopePath: out.path ?? a.grantedPaths[0] ?? "root",
            target: { type, id: req.id, label: out.label },
            idempotencyKey: req.idempotencyKey,
          });
          return { archived: true };
        },
      );
    }),
);

async function sessionStudioView(
  a: AuthData & { tenantID: string },
  eventId: string,
): Promise<SessionStudioWire> {
  const s = await scheduling.sessionInfo({ eventId });
  const all = await teams();
  const t = all.get(s.team.id);
  if (!t || !canReadTeam(a, t))
    throw coded.notFound("studio_session_not_found", "session not found");
  const orm = await getOrm();
  return withTenant(orm, a, async (em) => {
    const plans = await em.find(PlanRow, { archivedAt: null, teamId: t.id });
    const lineups = await em.find(LineupRow, { archivedAt: null, teamId: t.id });
    const plan =
      plans.find((p) => p.id === s.event.sessionPlanId) ?? plans.find((p) => p.eventId === eventId);
    const lineup =
      lineups.find((l) => l.id === s.event.lineupId) ?? lineups.find((l) => l.eventId === eventId);
    return {
      eventId,
      // The attached plan carries its session's start, as the plan list does (review of R1-89).
      plan: plan ? planSummary(plan, t, s.event.startsAt) : null,
      lineup: lineup ? lineupSummary(lineup, t) : null,
      attachable: {
        plans: plans.filter((p) => !p.eventId).map((p) => planSummary(p, t)),
        lineups: lineups.filter((l) => !l.eventId).map((l) => lineupSummary(l, t)),
      },
      canEdit: canEditTeam(a, t),
    };
  });
}

/** What a session has attached from Studio, and what could be. */
export const sessionStudio = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/sessions/:eventId" },
  async (q: { eventId: string }): Promise<SessionStudioWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      return sessionStudioView(a, q.eventId);
    }),
);

/** Attach (or with `eventId: null` detach) a plan / lineup; sets the session's link in scheduling. */
export const attachToSession = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/studio/attach" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    id: string;
    eventId: string | null;
  }): Promise<{ session: SessionStudioWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      if (req.kind !== "plan" && req.kind !== "lineup")
        throw coded.invalidArgument("studio_kind_is_plan_lineup", "kind is plan | lineup");
      const kind = req.kind;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "attachToSession",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const all = await teams();
          const { from, teamId } = await withTenant(orm, a, async (em) => {
            const row =
              kind === "plan"
                ? await em.findOne(PlanRow, { id: req.id as never, archivedAt: null })
                : await em.findOne(LineupRow, { id: req.id as never, archivedAt: null });
            if (!row || !canReadItem(a, itemRef(row)))
              throw coded.notFound("studio_sessions_not_found", `${kind} not found`);
            const t = row.teamId ? all.get(row.teamId) : undefined;
            if (!t)
              throw coded.failedPrecondition(
                "studio_only_team_s_plan_or_lineup",
                "only a team's plan or lineup can go on its sessions",
              );
            if (!canEditTeam(a, t))
              throw coded.permissionDenied(
                "studio_you_cannot_plan_for_this_team",
                "you can't plan for this team",
              );
            if (req.eventId) {
              const s = await scheduling.sessionInfo({ eventId: req.eventId });
              if (s.team.id !== t.id)
                throw coded.failedPrecondition(
                  "studio_that_session_belongs_to_another_team",
                  "that session belongs to another team",
                );
              if (s.event.status === "cancelled")
                throw coded.failedPrecondition(
                  "studio_that_session_is_cancelled",
                  "that session is cancelled",
                );
              // One plan / lineup per session: the previous one is detached.
              const Row = kind === "plan" ? PlanRow : LineupRow;
              for (const other of await em.find(Row as typeof PlanRow, {
                eventId: req.eventId,
                archivedAt: null,
              }))
                if (other.id !== row.id) other.eventId = null;
            }
            const fromInner = row.eventId ?? null;
            row.eventId = req.eventId;
            row.updatedAt = new Date();
            await em.flush();
            return { from: fromInner, teamId: t.id };
          });
          await linkEvent(kind, req.id, from, req.eventId, teamId);
          await recordAudit(a, a.tenantID, {
            action: kind === "plan" ? "session_plan.saved" : "lineup.saved",
            scopePath: all.get(teamId)!.scopePath,
            target: { type: kind === "plan" ? "session_plan" : "lineup", id: req.id, label: null },
            changes: [{ field: "eventId", before: from, after: req.eventId, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { session: req.eventId ? await sessionStudioView(a, req.eventId) : null };
        },
      );
    }),
);

// --- My role (athletes, guardians) -------------------------------------------------------------

async function subjects(): Promise<Set<string>> {
  const r = await people.relationships();
  return new Set([...r.childIds, ...(r.athleteId ? [r.athleteId] : [])]);
}

function nameFrom(team: TeamInfo | undefined, athleteId: string) {
  const r = team?.roster.find((x) => x.athleteId === athleteId);
  return r ? `${r.firstName} ${r.lastName}` : "Athlete";
}

/** Shared boards and lineups the athlete (or the guardian's children) is on. */
export const myRoles = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/my-roles" },
  async (): Promise<{ roles: MyRoleCardWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      const who = await subjects();
      if (!who.size) return { roles: [] };
      const all = await teams();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const boards = (
          await em.find(BoardRow, { archivedAt: null, sharedWithAthletes: true })
        ).filter((b) => b.teamId);
        const lineups = await em.find(LineupRow, { archivedAt: null, sharedWithAthletes: true });
        const out: MyRoleCardWire[] = [];
        for (const athleteId of who) {
          for (const b of boards) {
            if (!b.athleteIds.includes(athleteId)) continue;
            const c = contentAs<BoardContent>(b.content);
            const r = myRoleOf(c, athleteId);
            const lane = c.swim?.lanes.find((l) => l.athleteIds.includes(athleteId as never));
            const t = all.get(b.teamId!);
            out.push({
              kind: "board",
              athleteId,
              athleteName: nameFrom(t, athleteId),
              id: b.id,
              title: b.title,
              sportKey: b.sportKey,
              team: t ? teamRef(t) : null,
              role: r?.token.role ?? lane?.name ?? null,
              note: r?.token.note ?? null,
              updatedAt: b.updatedAt.toISOString(),
            });
          }
          for (const l of lineups) {
            if (!l.athleteIds.includes(athleteId)) continue;
            const c = contentAs<Lineup>(l.content);
            const slot = c.slots.find((s) => s.athleteId === athleteId);
            const t = all.get(l.teamId);
            out.push({
              kind: "lineup",
              athleteId,
              athleteName: nameFrom(t, athleteId),
              id: l.id,
              title: l.title,
              sportKey: l.sportKey,
              team: t ? teamRef(t) : null,
              role: slot ? slot.role : "Bench",
              note: c.captainId === athleteId ? "Captain" : null,
              updatedAt: l.updatedAt.toISOString(),
            });
          }
        }
        return { roles: out.sort((x, y) => y.updatedAt.localeCompare(x.updatedAt)) };
      });
    }),
);

/** One shared board / lineup, with the athlete's slice. */
export const myRole = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/studio/my-roles/:id" },
  async (q: { id: string; athleteId?: string }): Promise<MyRoleViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("studio", a.tenantID);
      const who = await subjects();
      const athleteId = q.athleteId ?? [...who][0];
      if (!athleteId || !who.has(athleteId)) throw coded.notFound("studio_not_found", "not found");
      const all = await teams();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const b = await em
          .findOne(BoardRow, { id: q.id as never, archivedAt: null })
          .catch(() => null);
        if (b) {
          if (!b.sharedWithAthletes || !b.teamId || !b.athleteIds.includes(athleteId))
            throw coded.notFound("studio_board_not_found", "board not found");
          // Staff-only notes never reach an athlete or a guardian, in any form.
          const c = athleteBoardView(contentAs<BoardContent>(b.content));
          const t = all.get(b.teamId);
          return {
            athleteId,
            kind: "board",
            id: b.id,
            title: b.title,
            sportKey: b.sportKey,
            team: t ? teamRef(t) : null,
            content: contentAs<BoardContentWire>(c),
            role: myRoleOf(c, athleteId) as MyRoleViewWire["role"],
            lane:
              c.swim?.lanes.find((l) => l.athleteIds.includes(athleteId as never))?.name ?? null,
            updatedAt: b.updatedAt.toISOString(),
          };
        }
        const l = await em
          .findOne(LineupRow, { id: q.id as never, archivedAt: null })
          .catch(() => null);
        if (!l || !l.sharedWithAthletes || !l.athleteIds.includes(athleteId))
          throw coded.notFound("studio_not_found", "not found");
        const t = all.get(l.teamId);
        const names = new Map(
          l.athleteIds.map((id) => {
            const r = t?.roster.find((x) => x.athleteId === id);
            return [
              id,
              {
                athleteId: id as never,
                label: r ? `${r.firstName} ${r.lastName.charAt(0)}.` : "",
                number: null,
              },
            ] as const;
          }),
        );
        const content = lineupBoard(
          {
            ...contentAs<Lineup>(l.content),
            id: l.id as never,
            surfaceId: (l.surfaceId ?? null) as never,
            sportKey: l.sportKey as never,
          },
          names,
        );
        return {
          athleteId,
          kind: "lineup",
          id: l.id,
          title: l.title,
          sportKey: l.sportKey,
          team: t ? teamRef(t) : null,
          content: contentAs<BoardContentWire>(content),
          role: myRoleOf(content, athleteId) as MyRoleViewWire["role"],
          lane: null,
          updatedAt: l.updatedAt.toISOString(),
        };
      });
    }),
);

// --- medical status read model ------------------------------------------------------------------

/** Studio's medical words. ACA-3992: an injured athlete's note is never stored (no injury label). */
export const _medical = new Subscription(medicalStatusChanged, "studio-medical-status", {
  handler: async (m) => {
    const orm = await getOrm();
    await withTenant(orm, { tenantID: m.tenantId }, async (em) => {
      const r = await em.findOne(MedicalRow, { athleteId: m.athleteId as never });
      const at = new Date(m.occurredAt);
      if (r) {
        if (r.updatedAt > at) return;
        Object.assign(r, {
          status: m.status,
          statusNote: storedStatusNote(m.status, m.statusNote),
          clearance: m.clearance,
          updatedAt: at,
        });
      } else
        em.create(MedicalRow, {
          athleteId: m.athleteId as never,
          tenantId: m.tenantId as never,
          status: m.status,
          statusNote: storedStatusNote(m.status, m.statusNote),
          clearance: m.clearance,
          updatedAt: at,
        });
      await em.flush();
    });
  },
});
