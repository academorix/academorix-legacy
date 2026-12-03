import { localDateOf, utcToLocal, zonedWallToUtc } from "@academorix/domain";
import { newPublicId, toPublicId, fromPublicId, withTenant } from "@academorix/db";
import { scheduling, tenancy } from "~encore/clients";

import { clearStaff } from "../../../../care/safety/src/__tests__/testing";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { linkFamily } from "../../../people/src/__tests__/testing";
import { getOrm } from "../database/orm";

/*
 * Test world for the operations services (scheduling, attendance, facilities, front desk,
 * studio): an academy with a branch and two teams, rosters, a guardian, coaches, a front-desk
 * user, the season calendar and a few resources — all loaded through the services' own
 * endpoints with synthetic AuthData. Tests only; never imported by a handler.
 */

export const TZ = "Asia/Dubai";
const DAY = 86_400_000;

/** A local date `days` from today in the academy zone. */
export const dayFromNow = (days: number) => localDateOf(new Date(Date.now() + days * DAY), TZ);
/** The RRULE weekday code of the local date `days` from today. */
export const weekdayOf = (days: number) =>
  (["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const)[
    new Date(`${dayFromNow(days)}T12:00:00Z`).getUTCDay()
  ]!;
/** A UTC instant for a local wall time `days` from today. */
export const at = (days: number, hhmm: string) => zonedWallToUtc(`${dayFromNow(days)}T${hhmm}`, TZ);

const LAST_MINUTE = 23 * 60 + 59;

/**
 * The wall time `laterToday` answers at `now` (ms), or null when the academy day has no minute
 * left that starts safely after `now`. Pure, so it is tested at any hour. Tiers: at least nine
 * minutes ahead on a 5-minute mark; late in the day, at least 15 seconds ahead on a 5-minute
 * mark, then on the next minute. A tier that would cross midnight is skipped, never capped back
 * to a time already past.
 */
export function laterTodayAt(now: number): string | null {
  const today = localDateOf(new Date(now), TZ);
  for (const [leadMs, step] of [
    [9 * 60_000, 5],
    [15_000, 5],
    [15_000, 1],
  ] as const) {
    const local = utcToLocal(new Date(now + leadMs), TZ);
    if (local.slice(0, 10) !== today) continue;
    const [h = 0, m = 0] = local.slice(11, 16).split(":").map(Number);
    // The minute after now + lead (local times are whole minutes), up to the step.
    const mins = Math.ceil((h * 60 + m + 1) / step) * step;
    if (mins > LAST_MINUTE) continue;
    return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
  }
  return null;
}

/**
 * A wall time still ahead today (academy-local) for tests that need a session "today"
 * (`laterTodayAt`). A fixed hour ("23:00") is already in the past late in the day, and the API
 * rightly refuses to place a session in the past. In the last ~75 seconds of the academy day no
 * such minute is left: it waits (synchronously, so callers stay as they are) until the day has
 * turned, and answers for the new day.
 */
export function laterToday(): string {
  const hhmm = laterTodayAt(Date.now());
  if (hhmm) return hhmm;
  const tomorrow = zonedWallToUtc(`${dayFromNow(1)}T00:00`, TZ).getTime();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, tomorrow - Date.now() + 1_000);
  return laterTodayAt(Date.now()) ?? "00:10";
}

export interface OpsWorld {
  tenantId: string;
  rootPath: string;
  rootScopeId: string;
  branch: { id: string; path: string };
  /** `id` is the team id (`tea_…`); `scopeId` is the team's scope node (`scp_…`), the same row. */
  u10: { id: string; scopeId: string; path: string; athletes: string[] };
  u12: { id: string; scopeId: string; path: string; athletes: string[] };
  owner: AuthData;
  headCoach: AuthData;
  coach: AuthData;
  frontDesk: AuthData;
  guardian: AuthData;
  otherGuardian: AuthData;
  staff: { head: string; assistant: string; u12: string };
  resources: { venue: string; pitch1: string; pitch2: string; pool: string };
}

async function team(owner: AuthData, parentId: string, name: string) {
  const node = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "team", parentId, name },
    { authData: owner },
  );
  return {
    id: toPublicId("team", fromPublicId("scope", node.id)),
    path: node.path,
    scopeId: node.id,
  };
}

/** U10's roster entry for the world's i-th athlete. */
const u10Member = (id: string, i: number) => ({
  athleteId: id,
  firstName: i === 0 ? "Adam" : `Kid${i}`,
  lastName: i === 0 ? "Haddad" : `Family${i}`,
  dateOfBirth: "2017-03-01",
});

/**
 * Puts one more athlete (one people created, say) on U10's roster beside the world's own. The
 * roster sync replaces the list, so a second call replaces the first newcomer.
 */
export async function joinU10(
  w: OpsWorld,
  m: { athleteId: string; firstName: string; lastName: string; dateOfBirth: string },
): Promise<void> {
  await scheduling.syncRoster(
    { teamId: w.u10.id, members: [...w.u10.athletes.map(u10Member), m] },
    { authData: w.owner },
  );
}

export async function opsWorld(
  label = "ops",
  opts: {
    u10Size?: number;
    name?: string;
    flags?: Record<string, boolean>;
    businessType?: string;
  } = {},
): Promise<OpsWorld> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: opts.name ?? `${label} academy`,
    // A multi-sport academy carries every business-type feature, the front desk included (the
    // server refuses a module the type leaves out: ACA-2583, CTO ruling 2). A type-gate test
    // passes another type.
    businessType: opts.businessType ?? "multi_sport",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: opts.flags ?? {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  const branchNode = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "Downtown" },
    { authData: owner },
  );
  const u10 = await team(owner, branchNode.id, "U10 Boys");
  const u12 = await team(owner, branchNode.id, "U12 Girls");
  const staff = {
    head: newPublicId("staff"),
    assistant: newPublicId("staff"),
    u12: newPublicId("staff"),
  };

  const headCoach = authAs({
    tenantID: t.tenantId,
    grants: [grant("head_coach", u10.path)],
    name: "Omar Head",
  });
  const coach = authAs({
    tenantID: t.tenantId,
    grants: [grant("coach", u10.path)],
    name: "Lina Assist",
  });
  const frontDesk = authAs({
    tenantID: t.tenantId,
    grants: [grant("front_desk", t.rootPath)],
    name: "Dana Desk",
  });
  const guardian = authAs({
    tenantID: t.tenantId,
    grants: [grant("guardian", t.rootPath)],
    name: "Sara Parent",
  });
  const otherGuardian = authAs({
    tenantID: t.tenantId,
    grants: [grant("guardian", t.rootPath)],
    name: "Khalid Parent",
  });

  for (const [tm, name, coaches, age] of [
    [u10, "U10 Boys", [staff.head, staff.assistant], "U10"],
    [u12, "U12 Girls", [staff.u12], "U12"],
  ] as const)
    await scheduling.syncTeam(
      {
        teamId: tm.id,
        name,
        sportKey: "football",
        ageGroup: age,
        branchScopeId: branchNode.id,
        branchName: "Downtown",
        coachStaffIds: [...coaches],
        coaches: coaches.map((staffId, i) => ({
          staffId,
          userId: null,
          name: `Coach ${name} ${i + 1}`,
          title: i === 0 ? "Head coach" : "Assistant",
          role: i === 0 ? "head_coach" : "assistant",
        })),
      },
      { authData: owner },
    );

  const size = opts.u10Size ?? 6;
  const u10Athletes = Array.from({ length: size }, () => newPublicId("athlete"));
  const u12Athletes = Array.from({ length: 4 }, () => newPublicId("athlete"));
  await scheduling.syncRoster(
    {
      teamId: u10.id,
      members: u10Athletes.map(u10Member),
    },
    { authData: owner },
  );
  await scheduling.syncRoster(
    {
      teamId: u12.id,
      members: u12Athletes.map((id, i) => ({
        athleteId: id,
        firstName: `Girl${i}`,
        lastName: `Family${i}`,
        dateOfBirth: "2015-05-01",
      })),
    },
    { authData: owner },
  );
  await scheduling.syncPersonLinks(
    { userId: guardian.userID, links: [{ relation: "guardian", targetId: u10Athletes[0]! }] },
    { authData: owner },
  );
  await scheduling.syncPersonLinks(
    { userId: otherGuardian.userID, links: [{ relation: "guardian", targetId: u10Athletes[1]! }] },
    { authData: owner },
  );
  await scheduling.syncPersonLinks(
    { userId: headCoach.userID, links: [{ relation: "staff", targetId: staff.head }] },
    { authData: owner },
  );
  // The same guardian links in people: commerce lets a family pay only for its own child.
  await linkFamily(t.tenantId, guardian.userID, [u10Athletes[0]!]);
  await linkFamily(t.tenantId, otherGuardian.userID, [u10Athletes[1]!]);
  await scheduling.setScheduleCalendar(
    {
      idempotencyKey: idem(),
      timeZone: TZ,
      season: {
        seasonId: null,
        name: "2026/27",
        startsOn: dayFromNow(-30),
        endsOn: dayFromNow(150),
      },
      breaks: [
        {
          id: "brk_holiday",
          kind: "public_holiday",
          name: "Public holiday",
          startsOn: dayFromNow(40),
          endsOn: dayFromNow(40),
          closed: true,
        },
      ],
    },
    { authData: owner },
  );
  const venue = await scheduling.saveResource(
    { idempotencyKey: idem(), kind: "venue", name: "Sports Park", branchScopeId: branchNode.id },
    { authData: owner },
  );
  const pitch1 = await scheduling.saveResource(
    {
      idempotencyKey: idem(),
      kind: "pitch",
      name: "Pitch 1",
      branchScopeId: branchNode.id,
      parentId: venue.id,
      capacity: 24,
      sportKeys: ["football"],
    },
    { authData: owner },
  );
  const pitch2 = await scheduling.saveResource(
    {
      idempotencyKey: idem(),
      kind: "pitch",
      name: "Pitch 2",
      branchScopeId: branchNode.id,
      parentId: venue.id,
      capacity: 24,
      sportKeys: ["football"],
    },
    { authData: owner },
  );
  const pool = await scheduling.saveResource(
    {
      idempotencyKey: idem(),
      kind: "pool",
      name: "25m Pool",
      branchScopeId: branchNode.id,
      parentId: venue.id,
      capacity: 30,
      shared: true,
      sportKeys: ["swimming"],
    },
    { authData: owner },
  );
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    rootScopeId: t.rootScopeId,
    branch: { id: branchNode.id, path: branchNode.path },
    u10: { id: u10.id, scopeId: u10.scopeId, path: u10.path, athletes: u10Athletes },
    u12: { id: u12.id, scopeId: u12.scopeId, path: u12.path, athletes: u12Athletes },
    owner,
    headCoach,
    coach,
    frontDesk,
    guardian,
    otherGuardian,
    staff,
    resources: { venue: venue.id, pitch1: pitch1.id, pitch2: pitch2.id, pool: pool.id },
  };
}

/** A one-off U10 session `days` from now at `hhmm` (local) on Pitch 1. */
export async function oneOff(
  w: OpsWorld,
  days: number,
  hhmm = "17:00",
  opts: {
    teamId?: string;
    resourceIds?: string[];
    minutes?: number;
    coachStaffIds?: string[];
    kind?: "training" | "match";
  } = {},
) {
  const r = await scheduling.createSessions(
    {
      idempotencyKey: idem(),
      teamId: opts.teamId ?? w.u10.id,
      kind: opts.kind ?? "training",
      title: opts.kind === "match" ? "Friendly" : "Training",
      startLocal: `${dayFromNow(days)}T${hhmm}`,
      durationMinutes: opts.minutes ?? 60,
      resourceIds: opts.resourceIds ?? [w.resources.pitch1],
      coachStaffIds: opts.coachStaffIds ?? [w.staff.head, w.staff.assistant],
      recurrence: null,
      skipBreaks: false,
      rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
      acknowledgeWarnings: true,
    },
    { authData: w.owner },
  );
  return r.eventIds[0]!;
}

/** A U10 session starting `minutes` from now (attendance opens 30 minutes before). */
export async function soonSession(
  w: OpsWorld,
  minutes = 20,
  opts: {
    teamId?: string;
    resourceIds?: string[];
    coachStaffIds?: string[];
    /** An exact academy-local start (`YYYY-MM-DDTHH:mm`); `minutes` is then ignored. */
    startLocal?: string;
  } = {},
) {
  const startLocal = opts.startLocal ?? utcToLocal(new Date(Date.now() + minutes * 60_000), TZ);
  // A fresh coach each time: back-to-back test sessions must not double-book one. Not a team
  // coach, so it must pass safety's vetting gate (row 2.56) first.
  let coachStaffIds = opts.coachStaffIds;
  if (!coachStaffIds) {
    coachStaffIds = [newPublicId("staff")];
    await clearStaff(coachStaffIds, { authData: w.owner });
  }
  const r = await scheduling.createSessions(
    {
      idempotencyKey: idem(),
      teamId: opts.teamId ?? w.u10.id,
      kind: "training",
      title: "Training now",
      startLocal,
      durationMinutes: 60,
      resourceIds: opts.resourceIds ?? [],
      coachStaffIds,
      recurrence: null,
      skipBreaks: false,
      rsvp: { required: true, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 },
      acknowledgeWarnings: true,
    },
    { authData: w.owner },
  );
  return r.eventIds[0]!;
}

/**
 * A U10 (or `teamId`) session that starts later TODAY, academy-local, at any hour of the test run
 * (`laterToday`): "now + 20 minutes" lands tomorrow in the last 20 minutes of the day.
 */
export async function sessionLaterToday(
  w: OpsWorld,
  opts: { teamId?: string; coachStaffIds?: string[] } = {},
) {
  const hhmm = laterToday();
  return soonSession(w, 0, { ...opts, startLocal: `${dayFromNow(0)}T${hhmm}` });
}

/**
 * `count` copies of the session `templateId`, written straight into scheduling's table (a busy
 * academy without hundreds of API calls), starting evenly across [from, to) and as long as the
 * template. Tests only.
 */
export async function copySessions(
  w: OpsWorld,
  templateId: string,
  count: number,
  from: Date,
  to: Date,
): Promise<void> {
  const stepMs = Math.max(1, Math.floor((to.getTime() - from.getTime()) / count));
  await withTenant(await getOrm(), w.owner, async (em) => {
    const cols = (
      await em.execute<{ column_name: string }[]>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'events'
          ORDER BY ordinal_position`,
      )
    ).map((r) => r.column_name);
    const start = `(?::timestamptz + (g.n * ${stepMs}) * interval '1 millisecond')`;
    const params: unknown[] = [];
    const exprs = cols.map((c) => {
      if (c === "id") return "gen_random_uuid()";
      if (c === "starts_at") {
        params.push(from.toISOString());
        return start;
      }
      if (c === "ends_at") {
        params.push(from.toISOString());
        return `${start} + (e.ends_at - e.starts_at)`;
      }
      return `e.${c}`;
    });
    params.push(count - 1, fromPublicId("event", templateId));
    await em.execute(
      `INSERT INTO events (${cols.join(", ")})
       SELECT ${exprs.join(", ")} FROM events e, generate_series(0, ?::int) AS g(n)
        WHERE e.id = ?`,
      params,
    );
  });
}

/**
 * Puts a session's clock at `startsAt` / `endsAt` straight in scheduling's table: a session that
 * has already started, or has ended, which the API rightly never creates. Tests only.
 */
export async function setSessionTimes(
  w: OpsWorld,
  eventId: string,
  startsAt: Date,
  endsAt: Date,
): Promise<void> {
  await withTenant(await getOrm(), w.owner, async (em) => {
    await em.execute(`UPDATE events SET starts_at = ?, ends_at = ? WHERE id = ?`, [
      startsAt.toISOString(),
      endsAt.toISOString(),
      fromPublicId("event", eventId),
    ]);
  });
}
