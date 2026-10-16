import {
  lineupBoard,
  myRole as myRoleOf,
  type BoardContent,
  type Lineup,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { people, scheduling } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { medicalStatusChanged, type MedicalStatusChangedV1 } from "../../care/medical/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { BoardRow, DrillRow, LineupRow, MedicalRow, PlanRow } from "./entities";
import { getOrm } from "./orm";
import { linkEvent } from "./plans";
import {
  canEditDrill,
  canEditItem,
  canEditTeam,
  canReadItem,
  canReadTeam,
  lineupSummary,
  planSummary,
  storedContent,
  teamRef,
  teams,
  type TeamInfo,
} from "./shared";
import type { BoardContentWire, MyRoleCardWire, MyRoleViewWire, SessionStudioWire } from "./wire";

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
  { expose: true, auth: true, method: "PUT", path: "/studio/items/:kind/:id/archive" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    id: string;
  }): Promise<{ archived: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!["board", "drill", "plan", "lineup"].includes(req.kind))
        throw APIError.invalidArgument("kind is board | drill | plan | lineup");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "archiveStudioItem", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            const id = req.id as never;
            if (req.kind === "board") {
              const b = await em.findOne(BoardRow, { id, archivedAt: null });
              if (!b || !canReadItem(a, itemRef(b))) throw APIError.notFound("board not found");
              if (!canEditItem(a, itemRef(b)))
                throw APIError.permissionDenied("you can't archive this board");
              b.archivedAt = now;
              for (const d of await em.find(DrillRow, { boardId: b.id })) d.boardId = null;
              await em.flush();
              return { label: b.title, path: b.scopePath ?? null, event: null as string | null };
            }
            if (req.kind === "drill") {
              const d = await em.findOne(DrillRow, { id, archivedAt: null });
              if (!d) throw APIError.notFound("drill not found");
              if (!canEditDrill(a, d))
                throw APIError.permissionDenied("you can't archive this drill");
              d.archivedAt = now;
              await em.flush();
              return { label: d.title, path: null, event: null };
            }
            if (req.kind === "plan") {
              const p = await em.findOne(PlanRow, { id, archivedAt: null });
              if (!p || !canReadItem(a, itemRef(p)))
                throw APIError.notFound("session plan not found");
              if (!canEditItem(a, itemRef(p)))
                throw APIError.permissionDenied("you can't archive this plan");
              const event = p.eventId ?? null;
              p.archivedAt = now;
              p.eventId = null;
              await em.flush();
              return { label: p.title, path: p.scopePath ?? null, event };
            }
            const l = await em.findOne(LineupRow, { id, archivedAt: null });
            if (!l || !canReadItem(a, itemRef(l))) throw APIError.notFound("lineup not found");
            if (!canEditItem(a, itemRef(l)))
              throw APIError.permissionDenied("you can't archive this lineup");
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
  if (!t || !canReadTeam(a, t)) throw APIError.notFound("session not found");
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
      plan: plan ? planSummary(plan, t) : null,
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
  { expose: true, auth: true, method: "GET", path: "/studio/sessions/:eventId" },
  async (q: { eventId: string }): Promise<SessionStudioWire> =>
    guard(async () => sessionStudioView(tenantCaller(), q.eventId)),
);

/** Attach (or with `eventId: null` detach) a plan / lineup; sets the session's link in scheduling. */
export const attachToSession = api(
  { expose: true, auth: true, method: "POST", path: "/studio/attach" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: string;
    id: string;
    eventId: string | null;
  }): Promise<{ session: SessionStudioWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.kind !== "plan" && req.kind !== "lineup")
        throw APIError.invalidArgument("kind is plan | lineup");
      const kind = req.kind;
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "attachToSession", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const all = await teams();
          const { from, teamId } = await withTenant(orm, a, async (em) => {
            const row =
              kind === "plan"
                ? await em.findOne(PlanRow, { id: req.id as never, archivedAt: null })
                : await em.findOne(LineupRow, { id: req.id as never, archivedAt: null });
            if (!row || !canReadItem(a, itemRef(row))) throw APIError.notFound(`${kind} not found`);
            const t = row.teamId ? all.get(row.teamId) : undefined;
            if (!t)
              throw APIError.failedPrecondition(
                "only a team's plan or lineup can go on its sessions",
              );
            if (!canEditTeam(a, t)) throw APIError.permissionDenied("you can't plan for this team");
            if (req.eventId) {
              const s = await scheduling.sessionInfo({ eventId: req.eventId });
              if (s.team.id !== t.id)
                throw APIError.failedPrecondition("that session belongs to another team");
              if (s.event.status === "cancelled")
                throw APIError.failedPrecondition("that session is cancelled");
              // One plan / lineup per session: the previous one is detached.
              const Row = kind === "plan" ? PlanRow : LineupRow;
              for (const other of await em.find(Row as typeof PlanRow, {
                eventId: req.eventId,
                archivedAt: null,
              }))
                if (other.id !== row.id) other.eventId = null;
            }
            const from = row.eventId ?? null;
            row.eventId = req.eventId;
            row.updatedAt = new Date();
            await em.flush();
            return { from, teamId: t.id };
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
  { expose: true, auth: true, method: "GET", path: "/studio/my-roles" },
  async (): Promise<{ roles: MyRoleCardWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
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
            const c = storedContent(b);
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
            const c = l.content as unknown as Lineup;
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
  { expose: true, auth: true, method: "GET", path: "/studio/my-roles/:id" },
  async (q: { id: string; athleteId?: string }): Promise<MyRoleViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const who = await subjects();
      const athleteId = q.athleteId ?? [...who][0];
      if (!athleteId || !who.has(athleteId)) throw APIError.notFound("not found");
      const all = await teams();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const b = await em
          .findOne(BoardRow, { id: q.id as never, archivedAt: null })
          .catch(() => null);
        if (b) {
          if (!b.sharedWithAthletes || !b.teamId || !b.athleteIds.includes(athleteId))
            throw APIError.notFound("board not found");
          const c = storedContent(b);
          const t = all.get(b.teamId);
          return {
            athleteId,
            kind: "board",
            id: b.id,
            title: b.title,
            sportKey: b.sportKey,
            team: t ? teamRef(t) : null,
            content: c as unknown as BoardContentWire,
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
          throw APIError.notFound("not found");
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
            ...(l.content as unknown as Lineup),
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
          content: content as unknown as BoardContentWire,
          role: myRoleOf(content, athleteId) as MyRoleViewWire["role"],
          lane: null,
          updatedAt: l.updatedAt.toISOString(),
        };
      });
    }),
);

// --- medical status read model ------------------------------------------------------------------

/**
 * `medical.status-changed` → coach-safe availability. Out-of-order redelivery never overwrites a
 * newer state (updated_at wins). Exported for tests: `encore test` doesn't deliver Pub/Sub.
 */
export async function onMedicalStatus(m: MedicalStatusChangedV1): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: m.tenantId }, async (em) => {
    const r = await em.findOne(MedicalRow, { athleteId: m.athleteId as never });
    const at = new Date(m.occurredAt);
    if (r) {
      if (r.updatedAt > at) return;
      Object.assign(r, {
        status: m.status,
        statusNote: m.statusNote,
        clearance: m.clearance,
        updatedAt: at,
      });
    } else
      em.create(MedicalRow, {
        athleteId: m.athleteId as never,
        tenantId: m.tenantId as never,
        status: m.status,
        statusNote: m.statusNote,
        clearance: m.clearance,
        updatedAt: at,
      });
    await em.flush();
  });
}

export const _medical = new Subscription(medicalStatusChanged, "studio-medical-status", {
  handler: onMedicalStatus,
});
