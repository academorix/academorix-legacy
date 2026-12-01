import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { info } from "encore.dev/log";
import {
  attendance,
  commerce,
  development,
  finance,
  frontdesk,
  people,
  safety,
  scheduling,
  tenancy,
} from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { breathe } from "#lib/seed/breathe";
import { authAs, grant } from "#lib/synthetic-auth";
import {
  ownConsentAnswers,
  whenSafetyKnows,
  type OwnConsentAnswer,
} from "../../modules/tenancy/actions/dev-seed-consents";
import { getOrm } from "../orm";
import {
  DEMO_RESOURCES,
  DEMO_TEAM_RESOURCE,
  demoEventTitle,
  type DemoWorld,
} from "#lib/seed/demo-world";

/*
 * The demo world beyond the tree / accounts / grants (dev seed only — local / development,
 * see services/platform/service-kit/seed/policy.ts): loaded
 * through the owners' endpoints so every downstream read model is built by the same events
 * production uses —
 *
 *   tenancy.saveStaff / saveSeason / saveTeam  → staff-changed, season-changed, team-changed
 *                                               (safety staff, calendar-sync links, scheduling,
 *                                               people, development, competition, reports)
 *   commerce.upsertPlan                         → membership plans
 *   people.createAthlete (guardians,            → athlete-registered (commerce membership + first
 *     enrollment, membership)                     invoice, safety, development, competition,
 *                                               reports, scheduling guardian links),
 *                                               enrollment-changed (rosters → roster-changed →
 *                                               safety), guardian-linked (iam guardian role),
 *                                               athlete-updated
 *   people.setConsents, as each guardian        → the Consent Centre's own decisions (staff never
 *     (after the family claims the link)          record a guardian's consent, ACA-2584)
 *   scheduling.createSessions (upcoming events) → session-changed (notifications, reports,
 *                                               finance, calendar-sync), trial-session-changed
 *
 * The seed also calls people.syncTeam / scheduling.syncTeam directly after each team: Pub/Sub
 * is asynchronous and the athletes created next must find their team immediately. Both are
 * idempotent upserts, so the team-changed delivery that follows is a no-op.
 *
 * Re-runnable over a half-built academy (tenancy/dev-seed.ts DEMO_SEEDED_FLAG): the services'
 * idempotency keys live in a per-instance cache that an instance restart empties, so every step
 * first looks at what is there — staff and seasons by name, athletes by name + birth date,
 * sessions by team + start, trial slots by team, the award template by kind — and only adds
 * what is missing. Finance writes keep durable keys; a replay refused as a "different request"
 * (a date in it moved on) means the record exists.
 */

/**
 * One slice of the world build — the review academy runs them as separate steps so a single
 * delivery never holds the whole build in memory (tenancy/review-run.ts):
 *   foundation  staff, seasons, plans, teams;
 *   people      athletes with guardians, family invites;
 *   sessions    spaces and the upcoming sessions;
 *   today       today's sessions, registers, desk, award template, the rest.
 * Each slice re-derives what it needs from the database (state checks), never from memory of
 * an earlier slice. Omitted = the whole world in one call.
 */
export type DemoWorldPart = "foundation" | "people" | "sessions" | "today";

/** The slice that ends the build: the academy is marked seeded after it. */
export const LAST_WORLD_PART: DemoWorldPart = "today";

export interface DemoWorldResult {
  staff: number;
  seasons: number;
  plans: number;
  teams: number;
  athletes: number;
  /** Athletes linked to their own login (older and adult athletes). */
  athleteLogins: number;
  sessions: number;
  /** Today's sessions, starting in about 20 minutes (the U10s and Lina's swim squad). */
  todaySessions: number;
  /** Attendance registers saved / submitted on today's sessions. */
  registers: number;
  /** Front-desk arrivals recorded today. */
  arrivals: number;
  skipped: string[];
  /** Steps that threw (in `skipped` too). Zero marks the academy finished. */
  failed: number;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errCode = (e: unknown) => (e as { code?: unknown } | null)?.code;

/** A write refused because an earlier (interrupted) run already made it. */
export function alreadyDone(e: unknown): boolean {
  return (
    errCode(e) === "already_exists" ||
    /used for a different request|already invited/i.test(errText(e))
  );
}

/** Await a write; one an earlier run already made counts as done. */
const replayed = (p: Promise<unknown>): Promise<unknown> =>
  p.catch((e: unknown) => {
    if (!alreadyDone(e)) throw e;
  });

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
  world: DemoWorld;
  tenantId: string;
  seeder: AuthData;
  /** demo-world scope key → real scope id */
  scopeIds: Map<string, string>;
  /** demo-world user key → real user id */
  userIds: Map<string, string>;
  emails: Map<string, string>;
  /** Seed the coaches' credentials here (bare POST /dev/seed); see SeedDemoTenancyOptions. */
  coachCredentials?: boolean;
  /**
   * The App Store review academy on production's one 512 MiB instance: no trials and no finance
   * records (console-only), a week of sessions instead of three, and a pause + full garbage
   * collection after each athlete, team and session (platform/service-kit/seed/breathe.ts).
   */
  lean?: boolean;
  /** Only this slice of the build (see DemoWorldPart); all of it when omitted. */
  part?: DemoWorldPart;
}): Promise<DemoWorldResult> {
  const { world, tenantId, seeder, scopeIds, userIds } = opts;
  const runs = (...parts: DemoWorldPart[]) => !opts.part || parts.includes(opts.part);
  const pause = opts.lean ? breathe : async () => {};
  const as = { authData: seeder };
  const out: DemoWorldResult = {
    staff: 0,
    seasons: 0,
    plans: 0,
    teams: 0,
    athletes: 0,
    athleteLogins: 0,
    sessions: 0,
    todaySessions: 0,
    registers: 0,
    arrivals: 0,
    skipped: [],
    failed: 0,
  };
  const key = (...p: string[]) => `seed-${tenantId}-${p.join("-")}`.slice(0, 128);
  const fail = (what: string, e: unknown) => {
    out.failed++;
    out.skipped.push(`${what}: ${errText(e)}`);
  };

  // What an earlier, interrupted run left in tenancy's own tables (empty on a new academy).
  const tenantUuid = fromPublicId("tenant", tenantId);
  const named = (table: "structure_staff" | "structure_seasons", idCol: string) =>
    getOrm().then((orm) =>
      withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<{ id: string; name: string }[]>(
          `SELECT ${idCol}::text AS id, profile->>'name' AS name FROM ${table} WHERE tenant_id = ?::uuid`,
          [tenantUuid],
        ),
      ),
    );
  const staffByName = new Map(
    (await named("structure_staff", "staff_id")).map((r) => [r.name, toPublicId("staff", r.id)]),
  );
  const seasonByName = new Map(
    (await named("structure_seasons", "season_id")).map((r) => [
      r.name,
      toPublicId("season", r.id),
    ]),
  );

  // 1. Staff → staff-changed.
  const staffIds = new Map<string, string>();
  for (const s of world.staff) {
    if (!runs("foundation")) {
      // A later slice reads the ids the foundation saved; nothing is written again.
      const have = staffByName.get(s.displayName);
      if (have) staffIds.set(s.id, have);
      continue;
    }
    const userId = userIds.get(s.userId) ?? null;
    const r = await tenancy.saveStaff(
      {
        staffId: staffByName.get(s.displayName) ?? null,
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
    if (!runs("foundation")) break;
    const r = await tenancy.saveSeason(
      {
        id: seasonByName.get(s.name) ?? null,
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
    // The people slice needs the plan ids; the key is durable (commerce), so this is a replay.
    if (!runs("foundation", "people")) break;
    const r = await commerce.upsertPlan(
      {
        idempotencyKey: key("plan", p.id),
        name: p.name,
        cadence: p.cadence,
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
    if (!runs("foundation")) {
      // A team's id is its scope's: a later slice needs the id, not another save.
      if (nodeId) teamIds.set(t.id, toPublicId("team", fromPublicId("scope", nodeId)));
      continue;
    }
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
    await pause();
  }

  const guardianIdentity = (seedUserId: string) => {
    const u = world.users.find((x) => x.id === seedUserId);
    // Spec 050 Requirement 13.1: every guardian has a real name — a link to an unknown user is a
    // seed bug, not a "Guardian" placeholder.
    if (!u?.firstName || !u.lastName)
      throw new Error(`demo world: guardian ${seedUserId} has no first and last name`);
    return {
      firstName: u.firstName,
      lastName: u.lastName,
      email: opts.emails.get(seedUserId) ?? "",
      phone: u?.phone ?? null,
    };
  };

  // 5. Athletes with guardians, placement and first membership → athlete-registered. No consents:
  //    staff never record a guardian's (ACA-2584); each guardian answers themself after 5a.
  if (opts.part === "foundation") return out;
  const athleteIds = new Map<string, string>();
  /** The guardians' own answers for the athletes made on this run (recorded after 5a). */
  const answers: OwnConsentAnswer[] = [];
  for (let cursor: string | undefined; ;) {
    const page = await people.listAthletes({ status: "all", limit: 100, cursor }, as);
    for (const r of page.items)
      athleteIds.set(
        `${r.athlete.firstName}|${r.athlete.lastName}|${r.athlete.dateOfBirth}`,
        r.athlete.id,
      );
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  for (const x of world.athletes) {
    const links = world.guardians
      .filter((g) => g.athleteId === x.id && userIds.has(g.userId))
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.order - b.order);
    // An athlete with their own login and no guardians is an adult: no guardian to copy in.
    const login = [...world.athleteLogins].find(([, athleteId]) => athleteId === x.id)?.[0];
    if (!links.length && !login) {
      out.skipped.push(`athlete ${x.firstName}: no guardian account`);
      continue;
    }
    const enr = world.enrollments.find((e) => e.athleteId === x.id && e.endedOn === null);
    const teamId = enr ? teamIds.get(enr.teamId) : undefined;
    const m = world.memberships.find((mm) => mm.athleteId === x.id);
    const payer = m ? links.findIndex((g) => g.userId === m.payerUserId) : -1;
    const planId = m ? planIds.get(m.planId)?.id : undefined;
    try {
      const loginUserId = login ? userIds.get(login) : undefined;
      const have = athleteIds.get(`${x.firstName}|${x.lastName}|${x.dateOfBirth}`);
      if (have) {
        out.athletes++;
        if (loginUserId) {
          await replayed(people.linkAthleteLogin({ athleteId: have, userId: loginUserId }, as));
          out.athleteLogins++;
        }
        continue;
      }
      const created = await people.createAthlete(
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
      answers.push(...ownConsentAnswers(created.athlete.id, x.dateOfBirth, links, userIds));
      if (loginUserId) {
        await people.linkAthleteLogin({ athleteId: created.athlete.id, userId: loginUserId }, as);
        out.athleteLogins++;
      }
    } catch (e) {
      fail(`athlete ${x.firstName}`, e);
    }
    await pause();
  }

  // 5a. Demo families have claimed their invites (spec 052): a staff-typed guardian link waits
  //     in pending_claim until the guardian accepts, and only an active link reads the child.
  for (const userId of new Set(
    world.guardians.map((g) => userIds.get(g.userId)).filter((u): u is string => Boolean(u)),
  )) {
    const family = { authData: authAs({ tenantID: tenantId, userID: userId, grants: [] }) };
    try {
      const { invites } = await people.myFamilyInvites(family);
      for (const inv of invites.filter((i) => i.tenantId === tenantId))
        await people.acceptFamilyInvite(
          { idempotencyKey: key("accept", inv.inviteId), id: inv.inviteId },
          family,
        );
    } catch (e) {
      fail(`family invite ${userId}`, e);
    }
  }

  //     Then each guardian's own consent answers, given by the guardian on their now active link
  //     (ACA-2584, CTO ruling FIG-88; dev-seed-consents.ts). Only for athletes made on this run: a
  //     rerun finds the athlete and its answers already there and records nothing again. Safety
  //     hears of the athlete and of the claimed link by events (athlete-registered,
  //     guardian-linked); until then it answers safety_athlete_not_found and records nothing, so
  //     the same call waits for it, bounded (whenSafetyKnows, dev-seed-consents.ts).
  for (const ans of answers) {
    const guardian = { authData: authAs({ tenantID: tenantId, userID: ans.userId, grants: [] }) };
    try {
      await whenSafetyKnows(() =>
        people.setConsents(
          {
            idempotencyKey: key("consents", ans.athleteId, ans.userId),
            athleteId: ans.athleteId,
            consents: ans.consents,
          },
          guardian,
        ),
      );
    } catch (e) {
      fail(`consents ${ans.athleteId}`, e);
    }
  }

  if (opts.part === "people") return out;

  // 5b. The bookable spaces (pitches, courts, the pool) before any session is booked, so every
  //     session names its space instead of "To be confirmed". Found by name on a rerun.
  const resourceIds = new Map<string, string>();
  try {
    const have = (await scheduling.resources({}, as)).items;
    for (const r of DEMO_RESOURCES) {
      const branchScopeId = scopeIds.get(r.branch);
      if (!branchScopeId) continue;
      const found = have.find((x) => x.name === r.name && x.branchScopeId === branchScopeId);
      const saved =
        found ??
        (await scheduling.saveResource(
          {
            idempotencyKey: key("resource", r.key),
            kind: r.kind,
            name: r.name,
            branchScopeId,
            capacity: r.capacity,
            shared: false,
            sportKeys: [r.sport],
          },
          as,
        ));
      resourceIds.set(r.key, saved.id);
    }
  } catch (e) {
    fail("resources", e);
  }
  const spaceOf = (seedTeamId: string) => {
    const k = DEMO_TEAM_RESOURCE[seedTeamId];
    const id = k ? resourceIds.get(k) : undefined;
    return id ? [id] : [];
  };

  // Today's sessions (6b) start in about 20 minutes and last an hour; the demo schedule keeps
  // that hour free so their coaches aren't double-booked.
  const soon = new Date(Date.now() + 20 * 60_000);
  soon.setUTCSeconds(0, 0);
  const soonEnd = soon.getTime() + 60 * 60_000;

  // 6. Upcoming sessions (the next three weeks) → session-changed.
  const now = Date.now();
  const horizon = now + (opts.lean ? 7 : 21) * 86_400_000;
  const existing = (
    await scheduling.events(
      {
        from: new Date(now - 2 * 3_600_000).toISOString(),
        to: new Date(horizon + 86_400_000).toISOString(),
        view: "coach",
      },
      as,
    )
  ).items.map((x) => x.event);
  const planned = new Set(existing.map((e) => `${e.teamId}|${Date.parse(e.startsAt)}`));
  // The hours kept free for today's sessions. A rerun must not move them: a window that slid
  // forward with the clock would free hours the first run skipped, and the rerun would book
  // sessions into them. A today session that already exists fixes its window.
  const todayTitleOf = (seedTeamId: string) =>
    demoEventTitle(
      world.teams.find((t) => t.id === seedTeamId) ?? { name: "Squad", sportKey: "generic" },
      "training",
      null,
    );
  const holds: { from: number; to: number }[] = [{ from: soon.getTime(), to: soonEnd }];
  for (const seedTeamId of ["tea_u10", "tea_swim"]) {
    const teamId = teamIds.get(seedTeamId);
    const title = todayTitleOf(seedTeamId);
    const kept = existing.find((e) => {
      const at = Date.parse(e.startsAt);
      return (
        e.teamId === teamId && e.title === title && at > now - 3_600_000 && at <= now + 1_800_000
      );
    });
    if (kept) holds.push({ from: Date.parse(kept.startsAt), to: Date.parse(kept.endsAt) });
  }
  const held = (start: number, end: number) => holds.some((h) => start < h.to && end > h.from);
  for (const ev of runs("sessions") ? world.events : []) {
    const at = Date.parse(ev.startsAt);
    const teamId = teamIds.get(ev.teamId);
    if (!teamId || ev.status === "cancelled" || at <= now || at > horizon) continue;
    if (held(at, Date.parse(ev.endsAt))) continue;
    if (planned.has(`${teamId}|${at}`)) {
      out.sessions++;
      continue;
    }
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
          resourceIds: spaceOf(ev.teamId),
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
      fail(`session ${ev.id}`, e);
    }
    await pause();
  }
  if (opts.part === "sessions") return out;
  // 6b. Today: a session starting in about 20 minutes for the U10s (Omar) and Lina's swim
  //     squad, so the desk has arrivals, coaches have registers open (attendance opens 30
  //     minutes before the start) and Lina has a session today. Sessions can't be placed in
  //     the past, so "today" starts now. Daniel (the console coach) is left free to book.
  const todayIds = new Map<string, string>();
  for (const seedTeamId of ["tea_u10", "tea_swim"]) {
    const teamId = teamIds.get(seedTeamId);
    const head = world.assignments.find(
      (a) => a.teamId === seedTeamId && a.role === "head_coach" && a.endedOn === null,
    );
    const coachStaffId = head ? staffIds.get(head.staffId) : undefined;
    if (!teamId || !coachStaffId) continue;
    const title = demoEventTitle(
      world.teams.find((t) => t.id === seedTeamId) ?? { name: "Squad", sportKey: "generic" },
      "training",
      null,
    );
    // An interrupted run's "today" session (it started ~20 minutes after that run) is reused
    // while it still runs; a regular session days ahead never matches.
    const today = existing.find((e) => {
      const at = Date.parse(e.startsAt);
      return (
        e.teamId === teamId && e.title === title && at > now - 3_600_000 && at <= now + 1_800_000
      );
    });
    if (today) {
      todayIds.set(seedTeamId, today.id);
      out.todaySessions++;
      continue;
    }
    try {
      const r = await scheduling.createSessions(
        {
          idempotencyKey: key("today", seedTeamId),
          teamId,
          kind: "training",
          title,
          startLocal: localOf(soon.toISOString()),
          durationMinutes: 60,
          resourceIds: spaceOf(seedTeamId),
          coachStaffIds: [coachStaffId],
          recurrence: null,
          skipBreaks: false,
          rsvp: {
            required: false,
            opensDaysBefore: 7,
            closesHoursBefore: 0,
            reminderHoursBefore: 0,
          },
          notes: null,
          acknowledgeWarnings: true,
        },
        as,
      );
      const eventId = r.eventIds[0];
      if (eventId) {
        todayIds.set(seedTeamId, eventId);
        out.todaySessions++;
      }
    } catch (e) {
      fail(`today ${seedTeamId}`, e);
    }
  }

  // Scheduling learns rosters from people's enrollment events (asynchronous); like the team
  // syncs above, push today's teams' rosters directly — an idempotent replace — so the
  // registers and the desk below see the athletes created a moment ago.
  const rosterOf = async (seedTeamId: string) => {
    const teamId = teamIds.get(seedTeamId);
    const eventId = todayIds.get(seedTeamId);
    if (!teamId || !eventId) return [];
    const { roster } = await people.teamRoster({ teamId }, as);
    await scheduling.syncRoster(
      {
        teamId,
        members: roster.map((r) => ({
          athleteId: r.athleteId,
          firstName: r.firstName,
          lastName: r.lastName,
          dateOfBirth: r.dateOfBirth,
          jerseyNumber: r.jerseyNumber,
        })),
      },
      as,
    );
    return (await scheduling.sessionInfo({ eventId }, as)).roster;
  };
  const coachAs = (seedTeamId: string) => {
    const head = world.assignments.find(
      (a) => a.teamId === seedTeamId && a.role === "head_coach" && a.endedOn === null,
    );
    const staff = head ? world.staff.find((s) => s.id === head.staffId) : undefined;
    const userId = staff ? userIds.get(staff.userId) : undefined;
    const team = world.teams.find((t) => t.id === seedTeamId);
    if (!staff || !userId || !team) return null;
    return {
      authData: authAs({
        tenantID: tenantId,
        userID: userId,
        name: staff.displayName,
        grants: [grant("head_coach", team.scopePath)],
      }),
    };
  };

  // Registers: the U10s submitted (a head coach's submit confirms it), the swim squad saved
  // as a draft — both with a late and an absent mark.
  for (const [seedTeamId, submit] of [
    ["tea_u10", true],
    ["tea_swim", false],
  ] as const) {
    const eventId = todayIds.get(seedTeamId);
    const coach = coachAs(seedTeamId);
    if (!eventId || !coach) continue;
    try {
      const roster = await rosterOf(seedTeamId);
      if (!roster.length) throw new Error("the team has no roster");
      await attendance.saveAttendance(
        {
          idempotencyKey: key("register", seedTeamId),
          eventId,
          version: 0,
          submit,
          marks: roster.map((r, i) =>
            i === 1
              ? { athleteId: r.athleteId, status: "late", minutesLate: 10, note: null }
              : i === 2
                ? { athleteId: r.athleteId, status: "absent", note: "No message from home" }
                : { athleteId: r.athleteId, status: "present", note: null },
          ),
        },
        coach,
      );
      out.registers++;
    } catch (e) {
      // `aborted`: the register moved past version 0 — an earlier run saved it.
      if (errCode(e) === "aborted") out.registers++;
      else fail(`register ${seedTeamId}`, e);
    }
  }

  // Front desk: the swim squad arriving — four arrived, two of them already checked in.
  const deskEventId = todayIds.get("tea_swim");
  const deskUserId = userIds.get("usr_hessa");
  if (deskEventId && deskUserId) {
    const desk = {
      authData: authAs({
        tenantID: tenantId,
        userID: deskUserId,
        name: "Hessa Al Suwaidi",
        grants: [grant("front_desk", world.tenant.slug)],
      }),
    };
    try {
      const roster = await rosterOf("tea_swim");
      const arrived = roster.slice(0, 4).map((r) => r.athleteId);
      if (arrived.length) {
        await frontdesk.deskCheckIn(
          {
            idempotencyKey: key("desk", "arrived"),
            eventId: deskEventId,
            athleteIds: arrived,
            stage: "arrived",
          },
          desk,
        );
        await frontdesk.deskCheckIn(
          {
            idempotencyKey: key("desk", "checked-in"),
            eventId: deskEventId,
            athleteIds: arrived.slice(0, 2),
            stage: "checked_in",
          },
          desk,
        );
        out.arrivals += arrived.length;
      }
    } catch (e) {
      fail("front desk", e);
    }
  }

  // 7. Teams › Trials: an upcoming trial session per active team with two invited children.
  const trialAt = new Date(now + 4 * 86_400_000);
  trialAt.setUTCHours(14, 0, 0, 0);
  const TRIALISTS = [
    ["Yusuf", "Rahman", "male", "Aisha"],
    ["Mila", "Kovac", "female", "Ivana"],
  ] as const;
  let trialTeams: Set<string>;
  // The lean (review) academy has no trials: every team counts as already having one.
  if (opts.lean) trialTeams = new Set(teamIds.values());
  else
    try {
      trialTeams = new Set(
        (await people.trialBoard(as)).slots
          .filter((x) => Date.parse(x.startsAt) > now)
          .map((x) => x.teamId),
      );
    } catch (e) {
      fail("trials", e);
      trialTeams = new Set(teamIds.values());
    }
  for (const t of world.teams) {
    const teamId = teamIds.get(t.id);
    const season = world.seasons.find((s) => s.id === t.seasonId);
    if (!teamId || t.status === "archived" || season?.status !== "active") continue;
    if (trialTeams.has(teamId)) continue;
    try {
      const slot = await people.createTrialSlot(
        {
          idempotencyKey: key("trial", t.id),
          teamId,
          startsAt: trialAt.toISOString(),
          durationMinutes: 60,
          capacity: 8,
        },
        as,
      );
      const year = new Date(now).getUTCFullYear() - (Number(/\d+/.exec(t.ageGroup)?.[0] ?? 11) - 1);
      for (const [i, [first, last, gender, parent]] of TRIALISTS.entries())
        await people.inviteTrialCandidate(
          {
            idempotencyKey: key("trialist", t.id, String(i)),
            slotId: slot.id,
            child: {
              firstName: first,
              lastName: last,
              dateOfBirth: `${year}-0${i + 3}-14`,
              gender,
            },
            guardian: {
              firstName: parent,
              lastName: last,
              email: `${parent.toLowerCase()}.${last.toLowerCase()}@example.com`,
              phone: null,
            },
            source: i ? "Open day" : "Website",
          },
          as,
        );
    } catch (e) {
      fail(`trial ${t.id}`, e);
    }
  }

  // 8. Development: an academy award template (the awards screens and the certificate). It
  //    needs no read model, so it is safe before people's events have reached development.
  try {
    const { templates } = await development.awardTemplates(as);
    if (!templates.some((x) => x.kind === "player_of_month"))
      await development.saveAwardTemplate(
        {
          idempotencyKey: key("award-template", "player-of-month"),
          kind: "player_of_month",
          name: "Player of the Month",
          description: "The coaches' pick for effort, attitude and progress this month.",
          sportKey: null,
          levels: [],
          oncePerPeriod: true,
          certificate: {
            title: "Player of the Month",
            body: "Awarded to {name} by {academy} for outstanding effort and progress.",
            accent: "gold",
          },
        },
        as,
      );
  } catch (e) {
    fail("award template", e);
  }

  // 9. Finance: categories, a VAT-registered vendor, a submitted bill, a monthly rent template
  //    (raises its due months), a coach's pay profile and this month's draft pay run — so the
  //    finance pages and the `owner-finance` contract scenario read real records. The IBAN is
  //    the published example (checksum-valid), not a real account.
  try {
    const branch = world.branches[0] ? scopeIds.get(world.branches[0].scopeId) : undefined;
    const coach = world.staff.find((s) => s.title === "head_coach") ?? world.staff[0];
    const coachStaffId = coach ? staffIds.get(coach.id) : undefined;
    if (branch && !opts.lean) {
      // A re-seed finds the category already there (a create never takes over a code).
      const category = async (code: string, name: string) => {
        try {
          return await finance.saveCategory(
            { idempotencyKey: key("fin-cat", code), code, name, vatReclaimable: true },
            as,
          );
        } catch (e) {
          const found = (await finance.categories(as)).categories.find((c) => c.code === code);
          if (!found) throw e;
          return found;
        }
      };
      const rent = await category("rent", "Rent");
      const kit = await category("equipment", "Equipment");
      const vendor = await finance.saveVendor(
        {
          idempotencyKey: key("fin-vendor", "sports-direct"),
          name: "Gulf Sports Supplies LLC",
          taxNumber: "100222333400003",
          defaultCategoryId: kit.id,
        },
        as,
      );
      const today = new Date().toISOString().slice(0, 10);
      await replayed(
        finance.submitExpense(
          {
            idempotencyKey: key("fin-expense", "cones"),
            branchScopeId: branch,
            categoryId: kit.id,
            payee: { kind: "vendor", vendorId: vendor.id },
            description: "Training cones and bibs",
            incurredOn: today,
            totalMinor: 8_400,
            vatRateBps: 500,
            receipt: null,
          },
          as,
        ),
      );
      const twoMonthsAgo = new Date(Date.now() - 62 * 86_400_000).toISOString().slice(0, 10);
      await replayed(
        finance.saveRecurringExpense(
          {
            idempotencyKey: key("fin-recurring", "rent"),
            branchScopeId: branch,
            categoryId: rent.id,
            payee: { kind: "vendor", vendorId: vendor.id },
            description: "Pitch lease",
            totalMinor: 1_050_000,
            vatRateBps: 500,
            cadence: "monthly",
            startsOn: twoMonthsAgo,
            endsOn: null,
          },
          as,
        ),
      );
      if (coachStaffId) {
        await replayed(
          finance.savePayProfile(
            {
              idempotencyKey: key("fin-profile", coachStaffId),
              staffId: coachStaffId,
              branchScopeId: branch,
              startsOn: "2025-01-01",
              endsOn: null,
              salaryMonthlyMinor: 1_200_000,
              allowances: [{ label: "Transport", monthlyMinor: 50_000 }],
              perSessionMinor: 0,
              perMatchMinor: null,
              assistantRateBps: 10_000,
              commissionBps: 0,
              bank: {
                bankName: "Emirates NBD",
                accountName: coach!.displayName,
                iban: "AE070331234567890123456",
                routingCode: "302620122",
              },
              wpsPersonId: "10020030040050",
            },
            as,
          ),
        );
        await replayed(
          finance.preparePayRun(
            { idempotencyKey: key("fin-run", today.slice(0, 7)), month: today.slice(0, 7) },
            as,
          ),
        );
      }
    }
  } catch (e) {
    fail("finance", e);
  }

  // 10. Coaches' working-with-children credentials (background check, licence, first aid): the
  //     staff-clearance gate refuses to assign a coach without them, so the local world (and
  //     the e2e suites on it) would have no assignable coach. Off in the full demo run, where
  //     the care area seeds them (with one expiring and one lapsed) and skips coaches that have any.
  const today = new Date();
  const day = (offset: number) =>
    new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const coaches = opts.coachCredentials
    ? world.staff.filter((x) => ["head_coach", "coach"].includes(x.title))
    : [];
  for (const s of coaches) {
    const staffId = staffIds.get(s.id);
    if (!staffId) continue;
    for (const [kind, issuer] of [
      ["background_check", "Dubai Police — Good Conduct"],
      ["licence", "UAE FA Grassroots C"],
      ["first_aid", "Red Crescent First Aid"],
    ] as const) {
      try {
        await safety.saveCredential(
          {
            idempotencyKey: key("cred", staffId, kind),
            staffId,
            kind,
            issuer,
            referenceLast4: "0000",
            issuedOn: day(-300),
            expiresOn: day(400),
          },
          as,
        );
      } catch (e) {
        out.skipped.push(
          `credential ${s.displayName} ${kind}: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  }

  if (out.skipped.length)
    info("dev seed: demo world items skipped", { skipped: out.skipped.slice(0, 20) });
  return out;
}
