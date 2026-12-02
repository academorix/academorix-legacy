import {
  addDays,
  localDateOf,
  parseIsoDateTime,
  planSubdivision,
  toFreeBusy,
  validateRatioRules,
  zonedWallToUtc,
  type Id,
  type RatioRule,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { raw } from "@mikro-orm/core";
import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { randomUUID } from "node:crypto";
import { tenancy } from "~encore/clients";

import { facilityOccupancyChanged } from "../../../../../../venue/facilities/src/infra/topics";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { scopeChanged } from "../../../../../../platform/tenancy/src/infra/topics";
import {
  BusyRow,
  EventRow,
  FacilitySlotRow,
  PersonLinkRow,
  RatioRulesRow,
  ResourceRow,
  RosterRow,
  RsvpRow,
  TeamRow,
  type Event,
} from "../../../database/entities/entities";
import { rosterChanged } from "../../../infra/topics";
import {
  eventWire,
  loadCalendar,
  resourceOf,
  resourceWire,
  slotOf,
} from "../services/model.service";
import { getOrm } from "../../../database/orm";
import { followTeamCoaches } from "../functions/sessions.function";
import type { ResourceWire, ScheduledEventWire } from "../functions/wire.function";
import { rebaseParams, rebaseSql } from "#lib/ltree";

/*
 * Internal endpoints (expose: false) — the read-model feeds owners call (structure, enrollment,
 * athletes, safety, staff calendar sync) and the reads attendance, facilities, front desk and
 * studio need. They run under the caller's AuthData (propagated by `~encore/clients`, or an
 * explicit `authData` from an event handler); tenant never comes from the body.
 */

// --- read-model feeds -------------------------------------------------------------------------

interface SyncTeamRequest {
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup?: string | null;
  branchScopeId?: string | null;
  branchName?: string;
  coachStaffIds?: string[];
  /** Coach names for session detail / the board (tenancy.team-changed carries them in prod). */
  coaches?: { staffId: string; userId: string | null; name: string; title: string; role: string }[];
  status?: "active" | "archived";
}

/** Upsert a team (a `team` scope node). Its path comes from tenancy, never from the body. */
export const syncTeam = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/teams" },
  async (req: SyncTeamRequest): Promise<{ id: string; scopePath: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const scopeId = toPublicId("scope", fromPublicId("team", req.teamId));
      const node = await tenancy.resolveScope({ scopeId });
      if (node.type !== "team")
        throw coded.invalidArgument(
          "scheduling_that_scope_node_is_not",
          "that scope node isn't a team",
        );
      const orm = await getOrm();
      // team-changed (subscriptions.ts) may insert the same row concurrently: a unique
      // violation means it won the race — run again and take the update path.
      const run = () =>
        withTenant(orm, a, async (em) => {
          const now = new Date();
          let t = await em.findOne(TeamRow, { id: req.teamId as never });
          if (!t)
            t = em.create(TeamRow, {
              id: req.teamId as never,
              tenantId: a.tenantID as never,
              scopeId: scopeId as never,
              scopePath: node.path,
              name: req.name,
              sportKey: req.sportKey,
              ageGroup: req.ageGroup ?? null,
              branchScopeId: (req.branchScopeId ?? null) as never,
              branchName: req.branchName ?? "",
              coachStaffIds: req.coachStaffIds ?? [],
              coaches: req.coaches ?? [],
              status: req.status ?? "active",
              updatedAt: now,
            });
          else {
            t.scopePath = node.path;
            t.name = req.name;
            t.sportKey = req.sportKey;
            t.ageGroup = req.ageGroup ?? null;
            t.branchScopeId = (req.branchScopeId ?? null) as never;
            t.branchName = req.branchName ?? t.branchName;
            if (req.coachStaffIds) {
              // Future sessions follow the team's coaches, as on team-changed (ACA-2202).
              await followTeamCoaches(em, t.id, t.coachStaffIds, req.coachStaffIds, now);
              t.coachStaffIds = req.coachStaffIds;
            }
            if (req.coaches) t.coaches = req.coaches;
            t.status = req.status ?? t.status;
            t.updatedAt = now;
          }
          await em.flush();
          return { id: t.id, scopePath: t.scopePath };
        });
      try {
        return await run();
      } catch (e) {
        if (!/duplicate key|23505/.test(String((e as { code?: string })?.code ?? e))) throw e;
        return run();
      }
    }),
);

interface RosterMember {
  athleteId: string;
  firstName: string;
  lastName: string;
  dateOfBirth?: string | null;
  jerseyNumber?: number | null;
  position?: string | null;
  eligibility?: "eligible" | "ineligible" | null;
}

/**
 * Replace a team's active roster (enrollment's `athlete-enrolled` / ended feed). New members
 * get a pending invitation to every upcoming session; leavers lose their pending ones.
 */
export const syncRoster = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/rosters" },
  async (req: { teamId: string; members: RosterMember[] }): Promise<{ size: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const team = await em.findOne(TeamRow, { id: req.teamId as never });
        if (!team) throw coded.notFound("scheduling_team_not_found", "team not found");
        const now = new Date();
        const current = await em.find(RosterRow, { teamId: req.teamId as never });
        const next = new Map(req.members.map((m) => [m.athleteId, m]));
        const leavers = current.filter((r) => !next.has(r.athleteId));
        for (const r of leavers) em.remove(r);
        const joiners: string[] = [];
        for (const m of req.members) {
          fromPublicId("athlete", m.athleteId);
          const r = current.find((x) => x.athleteId === m.athleteId);
          if (r) {
            r.firstName = m.firstName;
            r.lastName = m.lastName;
            r.dateOfBirth = m.dateOfBirth ?? null;
            if (m.jerseyNumber !== undefined) r.jerseyNumber = m.jerseyNumber;
            if (m.position !== undefined) r.position = m.position;
            if (m.eligibility !== undefined) r.eligibility = m.eligibility;
            r.updatedAt = now;
          } else {
            joiners.push(m.athleteId);
            em.create(RosterRow, {
              teamId: req.teamId as never,
              athleteId: m.athleteId as never,
              tenantId: a.tenantID as never,
              firstName: m.firstName,
              lastName: m.lastName,
              dateOfBirth: m.dateOfBirth ?? null,
              enrollmentId: null,
              jerseyNumber: m.jerseyNumber ?? null,
              position: m.position ?? null,
              eligibility: m.eligibility ?? null,
              updatedAt: now,
            });
          }
        }
        const upcoming = await em.find(EventRow, {
          teamId: req.teamId as never,
          status: "scheduled",
          startsAt: { $gt: now },
        });
        for (const e of upcoming) {
          for (const athleteId of joiners)
            em.create(RsvpRow, {
              eventId: e.id,
              athleteId: athleteId as never,
              tenantId: a.tenantID as never,
              scopeId: e.scopeId,
              scopePath: e.scopePath,
              status: "pending",
              note: null,
              respondedBy: null,
              respondedAt: null,
              version: 1,
            });
          if (leavers.length)
            await em.nativeDelete(RsvpRow, {
              eventId: e.id as never,
              athleteId: { $in: leavers.map((l) => l.athleteId) as never[] },
              status: "pending",
            });
        }
        await em.flush();
        if (joiners.length || leavers.length)
          await rosterChanged.publish({
            version: 1,
            dedupeKey: `roster:${req.teamId}:${Date.now()}`,
            tenantId: a.tenantID,
            teamId: req.teamId,
            teamName: team.name,
            teamPath: team.scopePath,
            joined: req.members
              .filter((m) => joiners.includes(m.athleteId))
              .map((m) => ({
                athleteId: m.athleteId,
                firstName: m.firstName,
                lastName: m.lastName,
                dateOfBirth: m.dateOfBirth ?? null,
              })),
            left: leavers.map((l) => l.athleteId),
            occurredAt: new Date().toISOString(),
          });
        return { size: req.members.length, teamPath: team.scopePath };
      });
      // Live: the team's session rosters (RSVP lists) refresh (ids only).
      await announce(
        recordChanged.publish(recordChange(a.tenantID, out.teamPath, "team", req.teamId, "update")),
      );
      return { size: out.size };
    }),
);

/** Replace a user's links (guardian of / is athlete / is staff) — athletes' + staff feeds. */
export const syncPersonLinks = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/person-links" },
  async (req: {
    userId: string;
    links: { relation: "guardian" | "self" | "staff"; targetId: string }[];
  }): Promise<{ links: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.userId);
      for (const l of req.links)
        fromPublicId(l.relation === "staff" ? "staff" : "athlete", l.targetId);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        await em.nativeDelete(PersonLinkRow, { userId: req.userId as never });
        const now = new Date();
        for (const l of req.links)
          em.create(PersonLinkRow, {
            userId: req.userId as never,
            relation: l.relation,
            targetId: l.targetId,
            tenantId: a.tenantID as never,
            updatedAt: now,
          });
        await em.flush();
        return { links: req.links.length };
      });
    }),
);

/** Safety's ratio rules (read on every check, so a settings save applies at once). */
export const syncRatioRules = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/ratio-rules" },
  async (req: { rules: RatioRule[] }): Promise<{ rules: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const problem = validateRatioRules(req.rules);
      if (problem) throw coded.invalidArgument("scheduling_invalid_argument", problem);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const row = await em.findOne(RatioRulesRow, { tenantId: a.tenantID as never });
        if (row) {
          row.rules = req.rules;
          row.updatedAt = new Date();
        } else
          em.create(RatioRulesRow, {
            tenantId: a.tenantID as never,
            rules: req.rules,
            updatedAt: new Date(),
          });
        await em.flush();
        return { rules: req.rules.length };
      });
    }),
);

/**
 * Replace a coach's synced busy blocks in a window (the calendar-sync worker's feed). Times
 * only: whatever the provider sent, titles never reach the table.
 */
export const replaceBusyBlocks = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/busy" },
  async (req: {
    staffId: string;
    provider: "google" | "microsoft";
    from: string;
    to: string;
    blocks: { start: string; end: string }[];
  }): Promise<{ blocks: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("staff", req.staffId);
      const from = new Date(req.from);
      const to = new Date(req.to);
      if (!(from < to))
        throw coded.invalidArgument(
          "scheduling_valid_window_is_required",
          "a valid window is required",
        );
      const blocks = toFreeBusy(req.staffId as Id<"staff">, req.provider, req.blocks);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        // Only this provider's blocks: approved leave (provider "leave") survives a calendar sync.
        await em.nativeDelete(BusyRow, {
          staffId: req.staffId as never,
          provider: req.provider,
          startsAt: { $lt: to },
          endsAt: { $gt: from },
        });
        for (const b of blocks)
          em.create(BusyRow, {
            id: randomUUID(),
            tenantId: a.tenantID as never,
            staffId: req.staffId as never,
            provider: b.provider,
            startsAt: new Date(b.start),
            endsAt: new Date(b.end),
          });
        await em.flush();
        return { blocks: blocks.length };
      });
    }),
);

const DAY_MS = 86_400_000;
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

/**
 * Approved staff leave (the front desk's approvals inbox): every staff profile linked to the
 * user is busy from `from` through `until` (whole days), so the planner and private-session
 * booking route around them. Re-running with the same dates is a no-op.
 */
export const recordStaffLeave = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/scheduling/leave",
    tags: ["writes-as-caller"],
  },
  async (req: { userId: string; from: string; until: string }): Promise<{ staffIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.userId);
      if (!isDay(req.from) || !isDay(req.until) || req.until < req.from)
        throw coded.invalidArgument(
          "scheduling_leave_needs_from_and_until",
          "leave needs a from and until day (YYYY-MM-DD)",
        );
      // shortcut: whole UTC days, not branch-local midnight; upgrade when branches carry a time zone here.
      const startsAt = new Date(`${req.from}T00:00:00Z`);
      const endsAt = new Date(Date.parse(`${req.until}T00:00:00Z`) + DAY_MS);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const links = await em.find(PersonLinkRow, {
          userId: req.userId as never,
          relation: "staff",
        });
        if (!links.length)
          throw coded.failedPrecondition(
            "scheduling_this_person_has_no_staff_profile",
            "this person has no staff profile to put on leave",
          );
        const staffIds = links.map((l) => l.targetId);
        await em.nativeDelete(BusyRow, {
          staffId: { $in: staffIds as never[] },
          provider: "leave",
          startsAt,
          endsAt,
        });
        for (const staffId of staffIds)
          em.create(BusyRow, {
            id: randomUUID(),
            tenantId: a.tenantID as never,
            staffId: staffId as never,
            provider: "leave",
            startsAt,
            endsAt,
          });
        await em.flush();
        return { staffIds };
      });
    }),
);

// --- reads for other services ----------------------------------------------------------------------

export interface SessionInfo {
  event: ScheduledEventWire;
  scopePath: string;
  team: { id: string; name: string; sportKey: string; ageGroup: string | null; branchName: string };
  coachStaffIds: string[];
  roster: { athleteId: string; firstName: string; lastName: string }[];
  /** Declined / cancelled invitations (reception shows them as "not coming"). */
  declined: string[];
  /** Confirmed invitations (attendance pre-fills them as present). */
  confirmed: string[];
  timeZone: string;
}

/** One session with its team and roster (attendance, front desk, studio). notFound across tenants. */
export const sessionInfo = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/session-info" },
  async (req: { eventId: string }): Promise<SessionInfo> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const e = await em.findOne(EventRow, { id: req.eventId as never });
        if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
        return (await sessionInfos(em, a.tenantID, [e]))[0]!;
      });
    }),
);

/** The most sessions one `sessionsBetween` read returns; a window holding more is refused. */
export const SESSIONS_BETWEEN_CEILING = 5_000;
/** One page of sessions: `sessionsBetween` reads in pages of this size; `sessionsInfo` takes at most this many. */
const SESSIONS_PAGE = 300;

/**
 * Up to 300 sessions by id, each as `sessionInfo` gives it, in the order asked (duplicates once).
 * An unknown id, or another academy's, is left out (RLS + the tenant filter), never an error.
 * More than 300 is refused (the caller batches), never cut short.
 */
export const sessionsInfo = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/sessions-info" },
  async (req: { eventIds: string[] }): Promise<{ sessions: SessionInfo[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.eventIds)];
      if (ids.length > SESSIONS_PAGE)
        throw coded.invalidArgument(
          "scheduling_ask_for_at_most_300_sessions",
          "Ask for at most 300 sessions at a time",
        );
      if (!ids.length) return { sessions: [] };
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = await em.find(EventRow, { id: { $in: ids as never[] } });
        const byId = new Map(
          (await sessionInfos(em, a.tenantID, rows)).map((s) => [s.event.id as string, s]),
        );
        return { sessions: ids.flatMap((id) => byId.get(id) ?? []) };
      });
    }),
);

export interface ImportedSessionWire {
  externalId: string;
  eventId: string;
  /** scheduled | cancelled */
  status: string;
  teamId: string;
  scopePath: string;
  startsAt: string;
  endsAt: string;
  /** The team's current roster (public athlete ids): history marks are for these athletes. */
  athleteIds: string[];
}

/**
 * Sessions loaded by the history import (`history-import.ts`), by their external ids — the
 * attendance history import's way to find the session a mark belongs to. Only imported sessions
 * answer, so a normal session can never receive history marks. Tenant from AuthData.
 */
export const importedSessions = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/imported-sessions" },
  async (req: { externalIds: string[] }): Promise<{ sessions: ImportedSessionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.externalIds)].slice(0, 5000);
      if (!ids.length) return { sessions: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          EventRow,
          { externalId: { $in: ids }, importedAt: { $ne: null } },
          { filters: { scope: false } },
        );
        const roster = rows.length
          ? await em.find(RosterRow, {
              teamId: { $in: [...new Set(rows.map((e) => e.teamId as string))] as never[] },
            })
          : [];
        return {
          sessions: rows.map((e) => ({
            externalId: e.externalId as string,
            eventId: e.id as string,
            status: e.status,
            teamId: e.teamId as string,
            scopePath: e.scopePath,
            startsAt: e.startsAt.toISOString(),
            endsAt: e.endsAt.toISOString(),
            athleteIds: roster
              .filter((r) => r.teamId === e.teamId)
              .map((r) => r.athleteId as string),
          })),
        };
      });
    }),
);

async function sessionInfos(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  tenantId: string,
  events: Event[],
): Promise<SessionInfo[]> {
  const teamIds = [...new Set(events.map((e) => e.teamId as string))];
  const teams = new Map(
    (await em.find(TeamRow, { id: { $in: teamIds as never[] } })).map((t) => [t.id as string, t]),
  );
  const roster = await em.find(RosterRow, { teamId: { $in: teamIds as never[] } });
  const answered = events.length
    ? await em.find(RsvpRow, {
        eventId: { $in: events.map((e) => e.id) as never[] },
        status: { $in: ["declined", "cancelled", "confirmed"] },
      })
    : [];
  const cal = await loadCalendar(tenantId);
  return events.map((e) => {
    const t = teams.get(e.teamId);
    return {
      event: eventWire(e),
      scopePath: e.scopePath,
      team: {
        id: e.teamId,
        name: t?.name ?? "",
        sportKey: e.sportKey,
        ageGroup: t?.ageGroup ?? null,
        branchName: t?.branchName ?? "",
      },
      coachStaffIds: [...e.coachStaffIds],
      roster: roster
        .filter((r) => r.teamId === e.teamId)
        .map((r) => ({ athleteId: r.athleteId, firstName: r.firstName, lastName: r.lastName })),
      declined: answered
        .filter((r) => r.eventId === e.id && r.status !== "confirmed")
        .map((r) => r.athleteId as string),
      confirmed: answered
        .filter((r) => r.eventId === e.id && r.status === "confirmed")
        .map((r) => r.athleteId as string),
      timeZone: cal.timeZone,
    };
  });
}

/**
 * Who hears about a team's fixture (notifications): users linked to an athlete on the roster
 * (guardian / self) and users linked to one of the team's coaches. `selves` pairs each rostered
 * athlete's own login with the athlete (the own-child goal alert names the scorer to them).
 * notFound across tenants.
 */
export const teamAudience = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/team-audience" },
  async (req: {
    teamId: string;
  }): Promise<{
    teamName: string;
    users: { userId: string; relation: string }[];
    selves: { userId: string; athleteId: string }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("team", req.teamId);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        // System caller (notifications) has no granted paths: the tenant filter + RLS still apply.
        const t = await em.findOne(
          TeamRow,
          { id: req.teamId as never },
          { filters: { scope: false } },
        );
        if (!t) throw coded.notFound("scheduling_team_not_found", "team not found");
        const athleteIds = (await em.find(RosterRow, { teamId: t.id as never })).map(
          (r) => r.athleteId as string,
        );
        const or = [
          ...(athleteIds.length
            ? [{ relation: { $in: ["guardian", "self"] }, targetId: { $in: athleteIds } }]
            : []),
          ...(t.coachStaffIds.length
            ? [{ relation: "staff", targetId: { $in: [...t.coachStaffIds] } }]
            : []),
        ];
        const links = or.length ? await em.find(PersonLinkRow, { $or: or as never }) : [];
        const users = new Map<string, string>();
        for (const l of links) if (!users.has(l.userId)) users.set(l.userId, l.relation);
        return {
          teamName: t.name,
          users: [...users].map(([userId, relation]) => ({ userId, relation })),
          selves: links
            .filter((l) => l.relation === "self")
            .map((l) => ({ userId: l.userId, athleteId: l.targetId })),
        };
      });
    }),
);

/**
 * The login of each staff member (coach) among `staffIds`, from the staff person links
 * (notifications: who hears about a moved or cancelled session). Ids only. Tenant from AuthData;
 * a staff id from another academy matches nothing (RLS).
 */
export const staffUsers = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/staff-users" },
  async (req: { staffIds: string[] }): Promise<{ users: { staffId: string; userId: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.staffIds)].slice(0, 200);
      for (const id of ids) fromPublicId("staff", id);
      if (!ids.length) return { users: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const links = await em.find(PersonLinkRow, {
          relation: "staff",
          targetId: { $in: ids },
        });
        const seen = new Set<string>();
        const users: { staffId: string; userId: string }[] = [];
        for (const l of links) {
          const key = `${l.targetId}:${l.userId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          users.push({ staffId: l.targetId as string, userId: l.userId as string });
        }
        return { users };
      });
    }),
);

/**
 * Sessions overlapping [from, to) (front desk's day board), earliest first. Read every page
 * in batches of 300, ordered by start and id so equal start times cannot drop sessions. The next
 * page starts after the previous page's last `(start to the millisecond, id)`, the same pair the
 * order uses, carried from the row as read (never re-read): sub-millisecond start times can't
 * repeat or skip a row at a page boundary, and a row deleted between pages can't end the read.
 *
 * Never a short list read as complete: a window holding more than `SESSIONS_BETWEEN_CEILING`
 * sessions is refused (`resource_exhausted`). Only `first` asks for a prefix, and says so.
 *
 * Callers narrow the read to avoid loading unrelated sessions:
 *   - `startingToday`: only sessions that start on the academy's local today (its calendar time
 *     zone), so yesterday's sessions in a wide window don't come first;
 *   - `teamIds`: only these teams' sessions (the caller resolved them from its own records);
 *   - `mine`: only sessions under the caller's own grants (AuthData, never input): a coach's
 *     teams. Every session the caller may act on lies under one of its grants;
 *   - `scheduledOnly`: only sessions still scheduled (not cancelled or done);
 *   - `first`: only the first 1 to 300 matches, earliest first (a preview, never the whole list).
 */
export const sessionsBetween = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/sessions-between" },
  async (req: {
    from: string;
    to: string;
    teamIds?: string[];
    mine?: boolean;
    startingToday?: boolean;
    scheduledOnly?: boolean;
    first?: number;
  }): Promise<{ sessions: SessionInfo[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (
        req.first !== undefined &&
        !(Number.isInteger(req.first) && req.first >= 1 && req.first <= SESSIONS_PAGE)
      )
        throw coded.invalidArgument(
          "scheduling_ask_for_1_to_300_sessions",
          "Ask for the first 1 to 300 sessions",
        );
      const orm = await getOrm();
      const teamIds = req.teamIds ? [...new Set(req.teamIds)] : null;
      if (teamIds && !teamIds.length) return { sessions: [] };
      let startsAt: Record<string, Date> = { $lt: new Date(req.to) };
      if (req.startingToday) {
        const { timeZone } = await loadCalendar(a.tenantID);
        const day = localDateOf(new Date(), timeZone);
        const dayStart = zonedWallToUtc(`${day}T00:00`, timeZone);
        const dayEnd = zonedWallToUtc(`${addDays(day, 1)}T00:00`, timeZone);
        const to = new Date(req.to);
        startsAt = { $gte: dayStart, $lt: dayEnd < to ? dayEnd : to };
      }
      const pageSize = req.first ?? SESSIONS_PAGE;
      return withTenant(orm, a, async (em) => {
        const sessions: SessionInfo[] = [];
        let read = 0;
        // The previous page's last row as it was read: its start (milliseconds, exactly as the
        // order below uses it) and id. Carried, never re-read, so a deleted row can't end the read.
        let after: { startsAt: Date; id: string } | undefined;
        for (;;) {
          const rows = await em.find(
            EventRow,
            {
              startsAt,
              endsAt: { $gt: new Date(req.from) },
              ...(teamIds ? { teamId: { $in: teamIds as never[] } } : {}),
              ...(req.scheduledOnly ? { status: "scheduled" } : {}),
              ...(after
                ? {
                    $and: [
                      {
                        [raw(
                          (al) =>
                            `(date_trunc('milliseconds', ${al}.starts_at), ${al}.id) > (?::timestamptz, ?::uuid)`,
                          [after.startsAt.toISOString(), fromPublicId("event", after.id)],
                        )]: [],
                      },
                    ],
                  }
                : {}),
            },
            {
              // Ordered on the start to the millisecond (what a JS Date carries), then id: the
              // cursor compares the same pair, so sub-millisecond starts can't repeat or skip.
              // An array: MikroORM 7 refuses a raw SQL key and a field key in one object.
              orderBy: [
                { [raw((al) => `date_trunc('milliseconds', ${al}.starts_at)`)]: "asc" },
                { id: "asc" },
              ],
              limit: pageSize,
              // The caller's own grants only (never the active scope view filter, never input).
              ...(req.mine ? { filters: { scope: { paths: [...a.grantedPaths] } } } : {}),
            },
          );
          read += rows.length;
          if (read > SESSIONS_BETWEEN_CEILING)
            throw coded.resourceExhausted(
              "scheduling_too_many_sessions",
              `More than ${SESSIONS_BETWEEN_CEILING.toLocaleString("en")} sessions fall in this window. Ask for a shorter window or fewer teams.`,
            );
          sessions.push(...(await sessionInfos(em, a.tenantID, rows)));
          if (req.first !== undefined || rows.length < pageSize) return { sessions };
          const last = rows[rows.length - 1]!;
          after = { startsAt: last.startsAt, id: last.id as string };
        }
      });
    }),
);

/** The most teams one `nextSessions` read answers for (a list page's teams, deduplicated). */
export const NEXT_SESSIONS_MAX_TEAMS = 200;

/** One team's next scheduled session, as the athletes list shows it (ACA-2678). */
export interface NextSessionWire {
  teamId: string;
  eventId: string;
  title: string;
  /** The session kind word (training, match …); wording is the caller's, from the sport's terminology. */
  kind: string;
  startsAt: string;
  endsAt: string;
}

/**
 * Each of these teams' next scheduled session (ACA-2678: the athletes list's "Next session" column;
 * people composes it for the athletes on one page, after it has decided which athletes the caller
 * may see). One answer per team that has an upcoming session: the earliest one that has not started
 * yet and is still scheduled (a cancelled or finished one never counts). A team
 * with none, or one outside the caller's view, is left out, never an error. At most
 * `NEXT_SESSIONS_MAX_TEAMS` teams per call (more is refused, the caller batches). Tenant from
 * AuthData; the caller's active scope view applies as everywhere else.
 */
export const nextSessions = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/next-sessions" },
  async (req: { teamIds: string[] }): Promise<{ sessions: NextSessionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.teamIds)];
      if (ids.length > NEXT_SESSIONS_MAX_TEAMS)
        throw coded.invalidArgument(
          "scheduling_ask_for_at_most_200_teams",
          `Ask for at most ${NEXT_SESSIONS_MAX_TEAMS} teams at a time`,
        );
      for (const id of ids) fromPublicId("team", id);
      if (!ids.length) return { sessions: [] };
      const now = new Date();
      return withTenant(await getOrm(), a, async (em) => {
        const sessions: NextSessionWire[] = [];
        for (const teamId of ids) {
          const e = await em.findOne(
            EventRow,
            { teamId: teamId as never, status: "scheduled", startsAt: { $gte: now } },
            { orderBy: [{ startsAt: "asc" }, { id: "asc" }] },
          );
          if (!e) continue;
          sessions.push({
            teamId,
            eventId: e.id as string,
            title: e.title,
            kind: e.kind,
            startsAt: e.startsAt.toISOString(),
            endsAt: e.endsAt.toISOString(),
          });
        }
        return { sessions };
      });
    }),
);

export interface TeamInfo {
  id: string;
  name: string;
  sportKey: string;
  ageGroup: string | null;
  scopePath: string;
  branchName: string;
  coachStaffIds: string[];
  /** The team's coaches (name, title, role, login) from its profile, head coach first. */
  coaches: { staffId: string; userId: string | null; name: string; title: string; role: string }[];
  level: string;
  roster: {
    athleteId: string;
    firstName: string;
    lastName: string;
    jerseyNumber: number | null;
    position: string | null;
    eligibility: string | null;
  }[];
}

/** Teams (optionally one) with rosters (studio). */
export const teamsInfo = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/teams-info" },
  async (req: { teamIds?: string[] }): Promise<{ teams: TeamInfo[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const teams = await em.find(TeamRow, {
          status: "active",
          ...(req.teamIds ? { id: { $in: req.teamIds as never[] } } : {}),
        });
        const roster = teams.length
          ? await em.find(RosterRow, { teamId: { $in: teams.map((t) => t.id) as never[] } })
          : [];
        return {
          teams: teams.map((t) => ({
            id: t.id,
            name: t.name,
            sportKey: t.sportKey,
            ageGroup: t.ageGroup ?? null,
            scopePath: t.scopePath,
            branchName: t.branchName,
            coachStaffIds: [...t.coachStaffIds],
            coaches: (t.coaches ?? []).map((c) => ({
              staffId: c.staffId,
              userId: c.userId ?? null,
              name: c.name,
              title: c.title,
              role: c.role,
            })),
            level: t.level,
            roster: roster
              .filter((r) => r.teamId === t.id)
              .map((r) => ({
                athleteId: r.athleteId,
                firstName: r.firstName,
                lastName: r.lastName,
                jerseyNumber: r.jerseyNumber ?? null,
                position: r.position ?? null,
                eligibility: r.eligibility ?? null,
              })),
          })),
        };
      });
    }),
);

export interface OccupancySlot {
  id: string;
  title: string;
  teamId: string;
  start: string;
  end: string;
  resourceIds: string[];
  coachStaffIds: string[];
  status: string;
  rosterSize: number;
}

/**
 * Facilities' view of the calendar: every resource, the sessions around [from, to) (with
 * roster sizes for shared-capacity maths), the zone and the closed days.
 */
export const occupancy = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/occupancy" },
  async (req: {
    from: string;
    to: string;
  }): Promise<{
    resources: (ResourceWire & { scopePath: string })[];
    sessions: OccupancySlot[];
    timeZone: string;
    breaks: {
      id: string;
      kind: string;
      name: string;
      startsOn: string;
      endsOn: string;
      closed: boolean;
    }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const res = await em.find(
          ResourceRow,
          { archivedAt: null },
          { orderBy: { sortOrder: "asc" } },
        );
        const events = await em.find(EventRow, {
          status: { $ne: "cancelled" },
          startsAt: { $lt: new Date(req.to) },
          endsAt: { $gt: new Date(req.from) },
        });
        const counts = new Map<string, number>();
        for (const r of await em.find(RosterRow, {
          teamId: { $in: [...new Set(events.map((e) => e.teamId))] as never[] },
        }))
          counts.set(r.teamId, (counts.get(r.teamId) ?? 0) + 1);
        const cal = await loadCalendar(a.tenantID);
        return {
          resources: res.map((r) => ({ ...resourceWire(resourceOf(r)), scopePath: r.scopePath })),
          sessions: events.map((e) => ({
            ...slotOf(e),
            resourceIds: [...e.resourceIds],
            coachStaffIds: [...e.coachStaffIds],
            status: e.status,
            rosterSize: counts.get(e.teamId) ?? 0,
          })),
          timeZone: cal.timeZone,
          breaks: cal.breaks.map((b) => ({ ...b })),
        };
      });
    }),
);

/** Split a space into sub-resources (facilities' subdivide). */
export const subdivideResource = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/scheduling/subdivide",
    tags: ["writes-as-caller"],
  },
  async (req: {
    resourceId: string;
    plan: { kind: string; names: string[]; capacityEach: number | null };
  }): Promise<{ created: ResourceWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const parent = await em.findOne(ResourceRow, {
          id: req.resourceId as never,
          archivedAt: null,
        });
        if (!parent) throw coded.notFound("scheduling_resource_not_found", "resource not found");
        const siblings = (
          await em.find(ResourceRow, { parentId: parent.id as never, archivedAt: null })
        ).map(resourceOf);
        const plan = planSubdivision(resourceOf(parent), req.plan as never, siblings);
        if (!plan.ok) throw coded.invalidArgument("scheduling_invalid_argument", plan.reason);
        let order = await em.count(ResourceRow, { scopeId: parent.scopeId as never });
        const now = new Date();
        const created = plan.parts.map((part) =>
          em.create(ResourceRow, {
            id: newPublicId("resource"),
            tenantId: a.tenantID as never,
            scopeId: parent.scopeId,
            scopePath: parent.scopePath,
            kind: part.kind,
            name: part.name,
            parentId: parent.id as never,
            capacity: part.capacity,
            shared: part.shared,
            staffId: null,
            sportKeys: [...part.sportKeys],
            sortOrder: order++,
            location: null,
            archivedAt: null,
            version: 1,
            createdAt: now,
            updatedAt: now,
          }),
        );
        await em.flush();
        return { created: created.map((r) => resourceWire(resourceOf(r))) };
      });
    }),
);

/** Rename / resize a space, or set its map location (facilities' update and venue publish). */
export const updateResource = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/scheduling/update-resource",
    tags: ["writes-as-caller"],
  },
  async (req: {
    resourceId: string;
    name?: string;
    capacity?: number | null;
    /** Where the space is on the map (a venue's published pin); null clears it. */
    location?: { lat: number; lng: number } | null;
  }): Promise<ResourceWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const r = await em.findOne(ResourceRow, { id: req.resourceId as never, archivedAt: null });
        if (!r) throw coded.notFound("scheduling_resource_not_found", "resource not found");
        if (req.name !== undefined) {
          if (!req.name.trim())
            throw coded.invalidArgument("scheduling_space_needs_name", "a space needs a name");
          r.name = req.name.trim();
        }
        if (req.capacity !== undefined) r.capacity = req.capacity;
        if (req.location !== undefined) {
          const g = req.location;
          if (
            g !== null &&
            !(Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180) // also false for NaN
          )
            throw coded.invalidArgument(
              "scheduling_invalid_argument",
              "a location is a latitude within 90 and a longitude within 180",
            );
          r.location = g === null ? null : { lat: g.lat, lng: g.lng };
        }
        r.version += 1;
        r.updatedAt = new Date();
        await em.flush();
        return resourceWire(resourceOf(r));
      });
    }),
);

// --- subscriptions --------------------------------------------------------------------------------

/** Scope moves rewrite the denormalised scope_path of everything under the old path. */
export const _scopeMoves = new Subscription(scopeChanged, "scheduling-rewrite-scope-paths", {
  handler: async (msg) => {
    const orm = await getOrm();
    await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      if (msg.kind === "moved" && msg.oldPath) {
        for (const table of ["teams", "resources", "series", "events", "rsvps"])
          await em.execute(
            `UPDATE ${table} SET scope_path = ${rebaseSql("scope_path")}
              WHERE scope_path <@ ?::ltree`,
            [...rebaseParams(msg.oldPath, msg.path), msg.oldPath],
          );
      }
      if (msg.kind === "archived" && msg.type === "team")
        await em.nativeUpdate(TeamRow, { scopeId: msg.scopeId as never }, { status: "archived" });
    });
  },
});

/** facilities' bookings + blocks become slots the conflict engine sees. */
export const _facilityOccupancy = new Subscription(
  facilityOccupancyChanged,
  "scheduling-facility-occupancy",
  {
    handler: async (msg) => {
      const orm = await getOrm();
      await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
        const row = await em.findOne(FacilitySlotRow, { id: msg.id });
        const values = {
          kind: msg.kind,
          resourceId: msg.resourceId as never,
          title: msg.title,
          startsAt: new Date(msg.startsAt),
          endsAt: new Date(msg.endsAt),
          headcount: msg.headcount,
          live: msg.live,
          updatedAt: new Date(msg.occurredAt),
        };
        if (row) {
          // Out-of-order redelivery never resurrects an older state.
          if (row.updatedAt > values.updatedAt) return;
          Object.assign(row, values);
        } else
          em.create(FacilitySlotRow, { id: msg.id, tenantId: msg.tenantId as never, ...values });
        await em.flush();
      });
    },
  },
);

/**
 * Coach Studio attaches (or detaches, `id: null`) a session plan or lineup to a session.
 * Studio checks the caller may edit the team; here the session must be the tenant's, not
 * cancelled, and (when given) of `teamId`. notFound across tenants.
 */
export const setSessionStudio = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/session-studio" },
  async (req: {
    eventId: string;
    kind: string;
    id: string | null;
    teamId?: string | null;
  }): Promise<{ sessionPlanId: string | null; lineupId: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.kind !== "plan" && req.kind !== "lineup")
        throw coded.invalidArgument("scheduling_kind_is_plan_lineup", "kind is plan | lineup");
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const e = await em.findOne(EventRow, { id: req.eventId as never });
        if (!e) throw coded.notFound("scheduling_session_not_found", "session not found");
        if (req.id && req.teamId && e.teamId !== req.teamId)
          throw coded.failedPrecondition(
            "scheduling_that_session_belongs_to_another_team",
            "that session belongs to another team",
          );
        if (req.id && e.status === "cancelled")
          throw coded.failedPrecondition(
            "scheduling_that_session_is_cancelled",
            "that session is cancelled",
          );
        if (req.kind === "plan") e.sessionPlanId = req.id;
        else e.lineupId = req.id;
        await em.flush();
        return {
          sessionPlanId: e.sessionPlanId ?? null,
          lineupId: e.lineupId ?? null,
          scopePath: e.scopePath,
        };
      });
      // Live: the session's plan / lineup chip refreshes (ids only).
      await announce(
        recordChanged.publish(
          recordChange(a.tenantID, out.scopePath, "event", req.eventId, "update"),
        ),
      );
      return { sessionPlanId: out.sessionPlanId, lineupId: out.lineupId };
    }),
);

/**
 * Internal (commerce's session reports, spec 058 E.41): display names for venue (res_…) and
 * coach (stf_…) ids, read from this academy's resources and team coach lists. Unknown ids are
 * left out.
 */
export const sessionLabelsInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/session-labels" },
  async (req: {
    resourceIds: string[];
    staffIds: string[];
  }): Promise<{ labels: { id: string; name: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const all = { filters: { scope: false } } as const;
        const resources = req.resourceIds.length
          ? await em.find(
              ResourceRow,
              { id: { $in: req.resourceIds.slice(0, 500) as never[] } },
              all,
            )
          : [];
        const want = new Set(req.staffIds);
        const staff = new Map<string, string>();
        if (want.size)
          for (const t of await em.find(TeamRow, {}, all))
            for (const c of t.coaches ?? []) if (want.has(c.staffId)) staff.set(c.staffId, c.name);
        return {
          labels: [
            ...resources.map((r) => ({ id: r.id as string, name: r.name })),
            ...[...staff].map(([id, name]) => ({ id, name })),
          ],
        };
      });
    }),
);

// --- staff status reads (workforce, ACA-1837) ------------------------------------------------------

/** One running or coming session a staff member coaches: its times and kind, nothing else. */
export interface StaffSessionWindowWire {
  /** The coach's login (usr_…). */
  userId: string;
  /** The session (evt_…). */
  sessionId: string;
  /** training | match | trial | private_session. */
  kind: string;
  startsAt: string;
  endsAt: string;
}

/** The widest window `staffSessionWindows` reads, and the most people it answers for. */
const STAFF_WINDOW_MAX_MS = 48 * 3_600_000;
const STAFF_WINDOW_MAX_USERS = 200;
const STAFF_WINDOW_CEILING = 5_000;

/**
 * Internal (workforce's staff status, ACA-1837): the scheduled sessions overlapping [from, to) that
 * each of `userIds` coaches, by their staff person links. Answers only the person, the session id, its
 * kind and its times: never a team, a venue, a resource, a roster or a title, so a status can never
 * show a place. A cancelled or completed session is left out. At most 200 people and a 48 hour
 * window. The academy's time zone comes along so the caller can work out the local day. Tenant from
 * AuthData; the scope filter is off on purpose (the caller may be a family member reading a
 * coach's word) and RLS still keeps every row inside the caller's academy.
 */
export const staffSessionWindows = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/staff-session-windows" },
  async (req: {
    userIds: string[];
    from: string;
    to: string;
  }): Promise<{ windows: StaffSessionWindowWire[]; timeZone: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const userIds = [...new Set(req.userIds)];
      if (userIds.length > STAFF_WINDOW_MAX_USERS)
        throw coded.invalidArgument(
          "scheduling_ask_for_at_most_200_people",
          "Ask for at most 200 people at a time",
        );
      for (const id of userIds) fromPublicId("user", id);
      const from = new Date(parseIsoDateTime(req.from, "from"));
      const to = new Date(parseIsoDateTime(req.to, "to"));
      if (to <= from || to.getTime() - from.getTime() > STAFF_WINDOW_MAX_MS)
        throw coded.invalidArgument(
          "scheduling_staff_window_invalid",
          "to must be after from, at most 48 hours",
        );
      const { timeZone } = await loadCalendar(a.tenantID);
      if (!userIds.length) return { windows: [], timeZone };
      return withTenant(await getOrm(), a, async (em) => {
        const links = await em.find(PersonLinkRow, { relation: "staff", userId: { $in: userIds } });
        const usersOfStaff = new Map<string, string[]>();
        for (const l of links) {
          const list = usersOfStaff.get(l.targetId);
          if (list) list.push(l.userId);
          else usersOfStaff.set(l.targetId, [l.userId]);
        }
        if (!usersOfStaff.size) return { windows: [], timeZone };
        const events = await em.find(
          EventRow,
          { status: "scheduled", startsAt: { $lt: to }, endsAt: { $gt: from } },
          {
            filters: { scope: false },
            orderBy: { startsAt: "asc" },
            limit: STAFF_WINDOW_CEILING + 1,
          },
        );
        if (events.length > STAFF_WINDOW_CEILING)
          throw coded.resourceExhausted(
            "scheduling_too_many_sessions",
            "Too many sessions in that window; ask for a shorter one",
          );
        const windows: StaffSessionWindowWire[] = [];
        for (const e of events) {
          const users = new Set<string>();
          for (const staffId of e.coachStaffIds)
            for (const u of usersOfStaff.get(staffId) ?? []) users.add(u);
          for (const userId of users)
            windows.push({
              userId,
              sessionId: e.id,
              kind: e.kind,
              startsAt: e.startsAt.toISOString(),
              endsAt: e.endsAt.toISOString(),
            });
        }
        return { windows, timeZone };
      });
    }),
);

/** The most coaches `familyCoaches` answers with. */
const FAMILY_COACHES_MAX = 500;

/**
 * Internal (workforce's staff status, ACA-1837): the logins of the coaches of the teams the CALLER's
 * family is on: the athletes the caller is linked to as guardian or as themselves (person links),
 * their active roster places, those teams' coaches. Ids only. The caller is the signed-in person,
 * never a request field; another academy's rows are invisible (RLS), and an athlete the caller is not
 * linked to adds nothing. A team that is archived adds nobody.
 */
export const familyCoaches = api(
  { expose: false, auth: true, method: "POST", path: "/internal/scheduling/family-coaches" },
  async (): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const mine = await em.find(PersonLinkRow, {
          userId: a.userID,
          relation: { $in: ["guardian", "self"] },
        });
        const athleteIds = [...new Set(mine.map((l) => l.targetId))];
        if (!athleteIds.length) return { userIds: [] };
        const rosters = await em.find(RosterRow, { athleteId: { $in: athleteIds } });
        const teamIds = [...new Set(rosters.map((r) => r.teamId))];
        if (!teamIds.length) return { userIds: [] };
        const teams = await em.find(
          TeamRow,
          { id: { $in: teamIds }, status: "active" },
          { filters: { scope: false } },
        );
        const users = new Set<string>();
        const unresolved = new Set<string>();
        for (const t of teams) {
          const known = new Map<string, string>();
          for (const c of t.coaches ?? []) if (c.userId) known.set(c.staffId, c.userId);
          for (const staffId of t.coachStaffIds) {
            const u = known.get(staffId);
            if (u) users.add(u);
            else unresolved.add(staffId);
          }
        }
        if (unresolved.size)
          for (const l of await em.find(PersonLinkRow, {
            relation: "staff",
            targetId: { $in: [...unresolved] },
          }))
            users.add(l.userId);
        return { userIds: [...users].slice(0, FAMILY_COACHES_MAX) };
      });
    }),
);
