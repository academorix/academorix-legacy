import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, competition, config, people, tenancy } from "~encore/clients";

import { applySquad } from "../../../../../../competitions/competition/src/modules/competition/actions/internal.action";
import { getOrm as competitionOrm } from "../../../../../../competitions/competition/src/database/orm";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { MatchReportRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Match report retention end to end (ACA-1404, AI-D18; DPIA C7, owner decision 2026-11-15): the
 * squad's ages come from people's real dates of birth, not from a stub, and the period is fixed
 * when a coach approves. An adult squad's approved reports are kept 2 years from approval; a squad
 * with one under-18 among adults keeps 7. The daily purge deletes each once its date passes, and
 * never an approved report at the 90-day draft cut. `reportRetainUntil` has its own unit test in
 * match-reports.test.ts; that suite's squad is unknown to people, so it only covers the fallback.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const FLAGS = ["match.eventLog", "ai.match.reports"] as const;
const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const born = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
const letters = (n = 6) =>
  Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join(
    "",
  );
const past = (days: number) => new Date(Date.now() - days * DAY).toISOString();

interface Team {
  id: string;
  coach: AuthData;
  athletes: string[];
  fixtureId: string;
}

let tenantId = "";
let owner: AuthData;
let adults: Team;
let mixed: Team;
let n = 0;

const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );

/** An athlete in people with a real date of birth; a minor needs a guardian, an adult has none. */
const athlete = async (age: number): Promise<string> => {
  const minor = age < 18;
  const r = await people.createAthlete(
    {
      idempotencyKey: idem(),
      athlete: {
        firstName: "Sami",
        lastName: `Senior${letters()}`,
        dateOfBirth: born(age),
        gender: "male",
      },
      guardians: minor
        ? [
            {
              firstName: "Mona",
              lastName: `Parent${letters()}`,
              email: `mona.${letters(8)}@example.com`,
              phone: "+971 50 111 2222",
              relationship: "mother",
              // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
              communication: { channels: ["email"], language: "en" },
            },
          ]
        : [],
      documents: [
        { type: "passport", number: "N5550123", issuedOn: "2024-01-10", expiresOn: "2029-01-09" },
      ],
      enrollment: null,
      membership: null,
    } as never,
    { authData: owner },
  );
  return r.athlete.id;
};

/** A team in tenancy + competition, its squad people's athletes of these ages, one played match. */
const team = async (branchId: string, name: string, ages: number[]): Promise<Team> => {
  const node = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "team", parentId: branchId, name },
    { authData: owner },
  );
  const id: string = toPublicId("team", fromPublicId("scope", node.id));
  await competition.syncTeam({
    tenantId,
    team: {
      id,
      scopePath: node.path,
      name,
      sportKey: "football",
      ageGroup: "Senior",
      level: "development",
      status: "active",
      seasonId: "sea_x",
    },
  });
  const athletes: string[] = [];
  for (const [i, age] of ages.entries()) {
    const athleteId = await athlete(age);
    // The squad row competition keeps (what people's enrollment event does).
    await withTenant(await competitionOrm(), { tenantID: tenantId }, (em) =>
      applySquad(em, tenantId, {
        enrollmentId: newPublicId("enrollment"),
        athleteId,
        teamId: id,
        jersey: i + 1,
        active: true,
      }),
    );
    athletes.push(athleteId);
  }
  const coach = authAs({ tenantID: tenantId, grants: [grant("coach", node.path)] });
  const c = await competition.createCompetition(
    {
      idempotencyKey: idem(),
      name: `${name} League`,
      format: "league",
      sportKey: "football",
      ageGroup: "Senior",
      organiser: "City Sunday League",
      startsOn: past(30).slice(0, 10),
      endsOn: null,
      doubleRoundRobin: true,
      entries: [
        { name, teamId: id },
        { name: "Harbour Rovers", teamId: null },
        { name: "Old Town United", teamId: null },
        { name: "Riverside Athletic", teamId: null },
      ],
      firstFixtureAt: past(30),
      intervalDays: 7,
      durationMin: 90,
      venue: "Sports Park",
    } as never,
    { authData: owner },
  );
  const f = c.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!;
  const tap = (over: Record<string, unknown>) => ({
    clientEventId: `mra-${++n}`,
    kind: "note",
    minute: 0,
    period: 1,
    ...over,
  });
  await competition.syncMatchEvents(
    {
      idempotencyKey: idem(),
      fixtureId: f.id,
      events: [
        tap({ kind: "kickoff", onPitch: athletes }),
        tap({ kind: "goal", minute: 30, side: "ours", athleteId: athletes[0] }),
        tap({ kind: "full_time", minute: 90 }),
      ] as never,
    },
    { authData: coach },
  );
  await competition.confirmFullTime(
    { idempotencyKey: idem(), fixtureId: f.id, version: f.version },
    { authData: coach },
  );
  return { id, coach, athletes, fixtureId: f.id };
};

const reportsOf = async (t: Team) =>
  (await assistant.matchReports({ fixtureId: t.fixtureId }, { authData: t.coach })).reports;
const rowsOf = async (t: Team) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(MatchReportRow, { fixtureId: t.fixtureId as never }),
  );
const yearsAfter = (d: Date, years: number) => {
  const x = new Date(d);
  x.setUTCFullYear(x.getUTCFullYear() + years);
  return x.toISOString();
};
/** Draft the reports and approve every one, as the team's coach. */
const draftAndApprove = async (t: Team) => {
  const drafted = await assistant.generateMatchReports(
    { idempotencyKey: idem(), fixtureId: t.fixtureId, locale: "en" },
    { authData: t.coach },
  );
  expect(drafted.reports.length).toBeGreaterThan(0);
  for (const r of drafted.reports) {
    const ok = await assistant.approveMatchReport(
      { idempotencyKey: idem(), id: r.id },
      { authData: t.coach },
    );
    expect(ok.status).toBe("approved");
  }
  return drafted.reports.length;
};

beforeAll(async () => {
  const label = "mradult";
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  tenantId = t.tenantId;
  owner = authAs({ tenantID: tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "Downtown" },
    { authData: owner },
  );
  for (const k of FLAGS) await flag(k, true);
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: owner },
  );
  // Adults only (30, 25 and a 19-year-old); and the same adults with one 16-year-old.
  adults = await team(branch.id, "Senior Men", [30, 25, 19]);
  mixed = await team(branch.id, "Senior Mixed", [30, 25, 16]);
});

afterAll(async () => {
  for (const k of FLAGS) await flag(k, null);
});

describe("match report retention, adult squad end to end", () => {
  let adultCount = 0;
  let mixedCount = 0;

  it("approval fixes the period from people's dates of birth: adults 2 years, any under-18 7 years", async () => {
    adultCount = await draftAndApprove(adults);
    mixedCount = await draftAndApprove(mixed);
    // No AI consent in either squad: team-wide coach + owner reports only, no family report.
    expect((await reportsOf(adults)).map((r) => r.role).sort()).toEqual(["coach", "owner"]);
    for (const r of await rowsOf(adults)) {
      expect(r.status).toBe("approved");
      expect(r.retainUntil?.toISOString()).toBe(yearsAfter(r.approvedAt!, 2));
    }
    for (const r of await rowsOf(mixed)) {
      expect(r.status).toBe("approved");
      expect(r.retainUntil?.toISOString()).toBe(yearsAfter(r.approvedAt!, 7));
    }
  });

  it("the daily purge keeps an adult squad's approved report until 2 years have passed", async () => {
    // The 90-day draft cut and the first year never touch an approved report.
    for (const days of [91, 366, 2 * 365 - 2]) {
      await assistant.purgeOldMatchReports({ at: at(days) });
      expect(await reportsOf(adults)).toHaveLength(adultCount);
      expect(await reportsOf(mixed)).toHaveLength(mixedCount);
    }
    // Two years after approval (plus the leap day of 2028 and a margin): the adult reports go,
    // the squad with an under-18 keeps its reports.
    await assistant.purgeOldMatchReports({ at: at(2 * 365 + 3) });
    expect(await reportsOf(adults)).toEqual([]);
    expect(await rowsOf(adults)).toEqual([]);
    expect(await reportsOf(mixed)).toHaveLength(mixedCount);
    await assistant.purgeOldMatchReports({ at: at(6 * 365 + 364) });
    expect(await reportsOf(mixed)).toHaveLength(mixedCount);
    await assistant.purgeOldMatchReports({ at: at(7 * 365 + 3) });
    expect(await reportsOf(mixed)).toEqual([]);
  });
});
