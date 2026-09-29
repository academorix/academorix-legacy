import type { buildWorld } from "@academorix/api/fixtures";
import { fromPublicId, toPublicId } from "@academorix/db";
import log from "encore.dev/log";
import { commerce, people, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "../lib/auth-data";

/*
 * The demo world beyond the tree / accounts / grants (dev seed only, local only): loaded
 * through the owners' endpoints so every downstream read model is built by the same events
 * production uses —
 *
 *   tenancy.saveStaff / saveSeason / saveTeam  → staff-changed, season-changed, team-changed
 *                                               (safety staff, calendar-sync links, scheduling,
 *                                               people, development, competition, reports)
 *   commerce.upsertPlan                         → membership plans
 *   people.createAthlete (guardians, consents,  → athlete-registered (commerce membership + first
 *     enrollment, membership)                     invoice, safety, development, competition,
 *                                               reports, scheduling guardian links),
 *                                               enrollment-changed (rosters → roster-changed →
 *                                               safety), guardian-linked (iam guardian role),
 *                                               athlete-updated
 *   scheduling.createSessions (upcoming events) → session-changed (notifications, reports,
 *                                               finance, calendar-sync), trial-session-changed
 *
 * The seed also calls people.syncTeam / scheduling.syncTeam directly after each team: Pub/Sub
 * is asynchronous and the athletes created next must find their team immediately. Both are
 * idempotent upserts, so the team-changed delivery that follows is a no-op.
 */

type World = ReturnType<typeof buildWorld>;

export interface DemoWorldResult {
  staff: number;
  seasons: number;
  plans: number;
  teams: number;
  athletes: number;
  sessions: number;
  skipped: string[];
}

const ZONE = "Asia/Dubai";

/** "2026-10-01T17:00" in the academy's zone for an ISO instant. */
function localOf(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  return `${p("year")}-${p("month")}-${p("day")}T${p("hour")}:${p("minute")}`;
}

const SEASON_STATUS = new Set(["upcoming", "active", "closed", "archived"]);
const STAFF_TITLES: Record<string, string> = {
  head_coach: "Head coach",
  coach: "Coach",
  assistant_coach: "Assistant coach",
  front_desk: "Front desk",
  admin: "Admin",
};

export async function seedDemoWorld(opts: {
  world: World;
  tenantId: string;
  seeder: AuthData;
  /** fixture scope id → real scope id */
  scopeIds: Map<string, string>;
  /** fixture user id → real user id */
  userIds: Map<string, string>;
  emails: Map<string, string>;
}): Promise<DemoWorldResult> {
  const { world, tenantId, seeder, scopeIds, userIds } = opts;
  const as = { authData: seeder };
  const out: DemoWorldResult = {
    staff: 0,
    seasons: 0,
    plans: 0,
    teams: 0,
    athletes: 0,
    sessions: 0,
    skipped: [],
  };
  const key = (...p: string[]) => `seed-${tenantId}-${p.join("-")}`.slice(0, 128);

  // 1. Staff → staff-changed.
  const staffIds = new Map<string, string>();
  for (const s of world.staff) {
    const userId = userIds.get(s.userId) ?? null;
    const r = await tenancy.saveStaff(
      {
        userId,
        name: s.displayName,
        title: STAFF_TITLES[s.title] ?? s.title,
        email: opts.emails.get(s.userId) ?? null,
        office: s.title === "front_desk" || s.title === "admin",
      },
      as,
    );
    staffIds.set(s.id, r.staffId);
    out.staff++;
  }

  // 2. Seasons → season-changed.
  const seasonIds = new Map<string, { id: string; name: string; status: string }>();
  for (const s of world.seasons) {
    const r = await tenancy.saveSeason(
      {
        name: s.name,
        status: SEASON_STATUS.has(s.status) ? s.status : "active",
        startsOn: s.startsOn,
        endsOn: s.endsOn,
      },
      as,
    );
    seasonIds.set(s.id, r);
    out.seasons++;
  }

  // 3. Membership plans (commerce owns them).
  const planIds = new Map<
    string,
    { id: string; name: string; price: { amountMinor: number; currency: string } }
  >();
  for (const p of world.plans) {
    const r = await commerce.upsertPlan(
      {
        idempotencyKey: key("plan", p.id),
        name: p.name,
        cadence: p.cadence as "monthly",
        priceMinor: p.price.amountMinor,
        currency: p.price.currency,
        description: p.description,
        active: true,
      },
      as,
    );
    planIds.set(p.id, { id: r.id, name: p.name, price: { ...p.price } });
    out.plans++;
  }

  // 4. Teams → team-changed (+ the direct syncs the athletes below need right away).
  const teamIds = new Map<string, string>();
  for (const t of world.teams) {
    const nodeId = scopeIds.get(t.scopeId);
    const season = seasonIds.get(t.seasonId);
    if (!nodeId || !season) {
      out.skipped.push(`team ${t.name}: no node / season`);
      continue;
    }
    const teamId = toPublicId("team", fromPublicId("scope", nodeId));
    teamIds.set(t.id, teamId);
    const rule = world.ageRules.find((r) => r.seasonId === t.seasonId && r.ageGroup === t.ageGroup);
    const win =
      world.windows.find((w) => w.scope.kind === "team" && w.scope.teamId === t.id) ??
      world.windows.find(
        (w) =>
          w.seasonId === t.seasonId &&
          (w.scope.kind === "season" ||
            (w.scope.kind === "programme" && w.scope.sportKey === t.sportKey)),
      );
    const plan =
      world.plans.find((p) => p.teamId === t.id) ?? world.plans.find((p) => p.teamId === null);
    const snap = await tenancy.saveTeam(
      {
        teamId,
        name: t.name,
        sportKey: t.sportKey,
        ageGroup: t.ageGroup,
        level: t.level,
        capacity: t.capacity,
        status: t.status,
        seasonId: season.id,
        ageRule: rule ? { cutoff: rule.cutoff, minAge: rule.minAge, maxAge: rule.maxAge } : null,
        registrationWindow: win
          ? {
              id: win.id,
              name: win.name,
              capacity: win.capacity,
              registered: win.registered,
              closesAt: win.closesAt,
            }
          : null,
        plan: plan ? (planIds.get(plan.id) ?? null) : null,
        coaches: world.assignments
          .filter((x) => x.teamId === t.id && x.endedOn === null && staffIds.has(x.staffId))
          .map((x) => ({
            staffId: staffIds.get(x.staffId)!,
            role: x.role === "head_coach" ? "head_coach" : "assistant",
          })),
      },
      as,
    );
    await people.syncTeam({
      tenantId,
      team: {
        id: snap.teamId,
        scopeId: snap.scopeId,
        scopePath: snap.scopePath,
        branchScopeId: snap.branch?.scopeId ?? snap.scopeId,
        branchPath: snap.branch?.path ?? snap.scopePath,
        branchName: snap.branch?.name ?? "",
        seasonId: season.id,
        seasonName: season.name,
        seasonStatus: season.status,
        name: snap.name,
        sportKey: snap.sportKey,
        ageGroup: snap.ageGroup,
        level: snap.level,
        capacity: snap.capacity,
        status: snap.status,
        ageRule: snap.ageRule,
        coachUserIds: snap.coaches.flatMap((c) => (c.userId ? [c.userId] : [])),
        plan: snap.plan,
        registrationWindow: snap.registrationWindow,
      },
    });
    // An archived node is not resolvable any more; scheduling only needs live teams.
    if (snap.status === "active")
      await scheduling.syncTeam(
        {
          teamId,
          name: snap.name,
          sportKey: snap.sportKey,
          ageGroup: snap.ageGroup,
          branchScopeId: snap.branch?.scopeId ?? null,
          branchName: snap.branch?.name ?? "",
          coachStaffIds: snap.coaches.map((c) => c.staffId),
          status: "active",
        },
        as,
      );
    out.teams++;
  }

  const guardianIdentity = (fixtureUserId: string) => {
    const u = world.users.find((x) => x.id === fixtureUserId);
    return {
      firstName: u?.firstName ?? "Guardian",
      lastName: u?.lastName ?? "",
      email: opts.emails.get(fixtureUserId) ?? "",
      phone: u?.phone ?? null,
    };
  };

  // 5. Athletes with guardians, consents, placement and first membership → athlete-registered.
  for (const x of world.athletes) {
    const links = world.guardians
      .filter((g) => g.athleteId === x.id && userIds.has(g.userId))
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.order - b.order);
    if (!links.length) {
      out.skipped.push(`athlete ${x.firstName}: no guardian account`);
      continue;
    }
    const enr = world.enrollments.find((e) => e.athleteId === x.id && e.endedOn === null);
    const teamId = enr ? teamIds.get(enr.teamId) : undefined;
    const m = world.memberships.find((mm) => mm.athleteId === x.id);
    const payer = m ? links.findIndex((g) => g.userId === m.payerUserId) : -1;
    const planId = m ? planIds.get(m.planId)?.id : undefined;
    try {
      await people.createAthlete(
        {
          idempotencyKey: key("athlete", x.id),
          athlete: {
            firstName: x.firstName,
            lastName: x.lastName,
            dateOfBirth: x.dateOfBirth,
            gender: x.gender,
            medicalNotes: x.medicalNotes,
          },
          // By e-mail: people reuses the seeded identity account (a userId must already be a
          // guardian people knows).
          guardians: links.map((g) => ({
            ...guardianIdentity(g.userId),
            relationship: g.relationship,
            isPrimary: g.isPrimary,
            consents: { ...g.consents },
            custodyNote: g.custodyNote,
            canPickUp: g.canPickUp,
            communication: {
              channels: [...g.communication.channels],
              language: g.communication.language,
            },
          })),
          documents: [],
          enrollment:
            teamId && enr
              ? { teamId, squadRole: enr.squadRole, jerseyNumber: enr.jerseyNumber }
              : null,
          membership: planId && payer >= 0 && teamId ? { planId, payer } : null,
          ageOverride: true,
        },
        as,
      );
      out.athletes++;
    } catch (e) {
      out.skipped.push(`athlete ${x.firstName}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // 6. Upcoming sessions (the next three weeks) → session-changed.
  const now = Date.now();
  const horizon = now + 21 * 86_400_000;
  for (const ev of world.events) {
    const at = Date.parse(ev.startsAt);
    const teamId = teamIds.get(ev.teamId);
    if (!teamId || ev.status === "cancelled" || at <= now || at > horizon) continue;
    const coaches = world.assignments
      .filter((a) => a.teamId === ev.teamId && a.endedOn === null && staffIds.has(a.staffId))
      .map((a) => staffIds.get(a.staffId)!);
    try {
      await scheduling.createSessions(
        {
          idempotencyKey: key("event", ev.id),
          teamId,
          kind: ev.kind,
          title: ev.title,
          startLocal: localOf(ev.startsAt),
          durationMinutes: Math.max(15, Math.round((Date.parse(ev.endsAt) - at) / 60_000)),
          resourceIds: [],
          coachStaffIds: coaches,
          recurrence: null,
          skipBreaks: false,
          rsvp: {
            required: true,
            opensDaysBefore: 7,
            closesHoursBefore: 2,
            reminderHoursBefore: 24,
          },
          notes: ev.notes,
          acknowledgeWarnings: true,
        },
        as,
      );
      out.sessions++;
    } catch (e) {
      out.skipped.push(`session ${ev.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (out.skipped.length)
    log.info("dev seed: demo world items skipped", { skipped: out.skipped.slice(0, 20) });
  return out;
}
