import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { onStaffChanged as calendarStaff } from "../../../../../../../academorix/operations/calendar-sync/src/modules/calendar_sync/actions/api.action";
import { StaffLinkRow } from "../../../../../../../academorix/operations/calendar-sync/src/database/entities/entities";
import { getOrm as calendarOrm } from "../../../../../../../academorix/operations/calendar-sync/src/database/orm";
import { onTeamChanged as competitionTeam } from "../../../../../../../academorix/coaching/competitions/src/modules/competition/listeners/subscriptions.listener";
import { CompTeamRow } from "../../../../../../../academorix/coaching/competitions/src/database/entities/entities";
import { getOrm as competitionOrm } from "../../../../../../../academorix/coaching/competitions/src/database/orm";
import {
  onSeasonChanged as devSeason,
  onTeamChanged as devTeam,
} from "../../../../../../../academorix/coaching/player-development/src/modules/development/listeners/subscriptions.listener";
import { DevTeamRow } from "../../../../../../../academorix/coaching/player-development/src/database/entities/entities";
import { getOrm as devOrm } from "../../../../../../../academorix/coaching/player-development/src/database/orm";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { TeamRefRow } from "../../../../../../../academorix/academy/people/src/database/entities/entities";
import { getOrm as peopleOrm } from "../../../../../../../academorix/academy/people/src/database/orm";
import {
  onAgeRuleChanged,
  onSeasonChanged,
  onTeamChanged as peopleTeam,
  onWindowChanged,
} from "../../../../../../../academorix/academy/people/src/modules/enrollment/listeners/structure.listener";
import {
  RptPersonRow,
  RptTeamRow,
} from "../../../../../../../academorix/insights/reports/src/database/entities/entities";
import { getOrm as reportsOrm } from "../../../../../../../academorix/insights/reports/src/database/orm";
import {
  onStaffChanged as reportsStaff,
  onTeamChanged as reportsTeam,
} from "../../../../../../../academorix/insights/reports/src/modules/read_models/listeners/subscriptions.listener";
import { StaffRow } from "../../../../../../../academorix/care/safety/src/database/entities/entities";
import { getOrm as safetyOrm } from "../../../../../../../academorix/care/safety/src/database/orm";
import { onStaffChanged as safetyStaff } from "../../../../../../../academorix/care/safety/src/modules/read_model/listeners/wiring.listener";
import {
  TeamRow,
  PersonLinkRow,
} from "../../../../../../../academorix/operations/scheduling/src/database/entities/entities";
import { getOrm as schedulingOrm } from "../../../../../../../academorix/operations/scheduling/src/database/orm";
import {
  onStaffChanged as schedulingStaff,
  onTeamChanged as schedulingTeam,
} from "../../../../../../../academorix/operations/scheduling/src/modules/scheduling/listeners/subscriptions.listener";
import type { StaffChangedV1, TeamChangedV1, TeamSnapshotV1 } from "../../../infra/topics";

let tenantId: string;
let owner: AuthData;
let teamId: string;
let headId: string;
let coachUser: string;
let season: { id: string };

const teamMsg = (team: TeamSnapshotV1, revision: number): TeamChangedV1 => ({
  version: 1,
  dedupeKey: `team:${team.teamId}:${revision}`,
  tenantId,
  kind: "updated",
  revision,
  team,
  occurredAt: new Date().toISOString(),
});

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "Structure group",
    slug: testSlug("str"),
    name: "Structure academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  tenantId = t.tenantId;
  owner = authAs({
    tenantID: tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia Owner",
  });
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "Downtown" },
    { authData: owner },
  );
  const node = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "team", parentId: branch.id, name: "U10 Boys" },
    { authData: owner },
  );
  teamId = toPublicId("team", fromPublicId("scope", node.id));
  coachUser = newPublicId("user");
  headId = (
    await tenancy.saveStaff(
      { userId: coachUser, name: "Omar Head", title: "Head coach", email: "omar@example.test" },
      { authData: owner },
    )
  ).staffId;
  season = await tenancy.saveSeason(
    { name: "2026/27", status: "active", startsOn: "2026-09-01", endsOn: "2027-06-30" },
    { authData: owner },
  );
});

describe("tenancy structure (the team / season / staff owner)", () => {
  it("saves a team profile and snapshots it with branch, season and coaches", async () => {
    const snap = await tenancy.saveTeam(
      {
        teamId,
        name: "U10 Boys",
        sportKey: "football",
        ageGroup: "U10",
        level: "Development",
        capacity: 18,
        status: "active",
        seasonId: season.id,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [{ staffId: headId, role: "head_coach" }],
      },
      { authData: owner },
    );
    expect(snap.branch?.name).toBe("Downtown");
    expect(snap.season?.name).toBe("2026/27");
    expect(snap.coaches).toEqual([
      {
        staffId: headId,
        userId: coachUser,
        name: "Omar Head",
        title: "Head coach",
        role: "head_coach",
      },
    ]);
    const age = await tenancy.setTeamAgeRule(
      { teamId, ageRule: { cutoff: "2026-12-31", minAge: 8, maxAge: 10 } },
      { authData: owner },
    );
    expect(age.ageRule?.maxAge).toBe(10);
    const win = await tenancy.setTeamWindow(
      {
        teamId,
        registrationWindow: {
          id: "win_1",
          name: "Autumn intake",
          capacity: 6,
          registered: 0,
          closesAt: "2026-10-31T00:00:00Z",
        },
      },
      { authData: owner },
    );
    expect(win.registrationWindow?.name).toBe("Autumn intake");
    expect(win.ageRule?.cutoff).toBe("2026-12-31"); // kept
    const all = await tenancy.structureTeams({ authData: owner });
    expect(all.teams.map((t) => t.teamId)).toEqual([teamId]);
    expect(
      (await tenancy.myStaff({ authData: authAs({ tenantID: tenantId, userID: coachUser }) }))
        .staffId,
    ).toBe(headId);
  });

  it("refuses a node that isn't a team and a coach without edit rights", async () => {
    const t = (await tenancy.structureTeams({ authData: owner })).teams[0]!;
    await expect(
      tenancy.saveTeam(
        { ...inputOf(t), teamId: toPublicId("team", fromPublicId("scope", t.branch!.scopeId)) },
        { authData: owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const coach = authAs({ tenantID: tenantId, grants: [grant("coach", t.scopePath)] });
    await expect(tenancy.saveTeam(inputOf(t), { authData: coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("settings pages merge and the account can be renamed", async () => {
    const key = "tenant:notifications";
    await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key, values: { quietFrom: "21:00" } },
      { authData: owner },
    );
    const saved = await tenancy.saveScopeSettings(
      { idempotencyKey: idem(), key, values: { digest: true, channels: ["push"] } },
      { authData: owner },
    );
    expect(saved.values).toEqual({ quietFrom: "21:00", digest: true, channels: ["push"] });
    expect((await tenancy.scopeSettings({ key }, { authData: owner })).values).toEqual(
      saved.values,
    );
    await expect(
      tenancy.scopeSettings({ key: "bad key" }, { authData: owner }),
    ).rejects.toMatchObject({
      code: "invalid_argument",
    });
    const acc = await tenancy.renameAccount(
      { idempotencyKey: idem(), name: "Renamed group" },
      { authData: owner },
    );
    expect(acc.name).toBe("Renamed group");
    expect((await tenancy.account({ authData: owner })).name).toBe("Renamed group");
  });
});

function inputOf(t: TeamSnapshotV1) {
  return {
    teamId: t.teamId,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup,
    level: t.level,
    capacity: t.capacity,
    status: t.status as "active",
    seasonId: t.season?.id ?? null,
    ageRule: t.ageRule,
    registrationWindow: t.registrationWindow,
    plan: t.plan,
    coaches: t.coaches.map((c) => ({ staffId: c.staffId, role: c.role })),
  };
}

describe("subscribers follow team-changed / season / age-rule / window / staff-changed", () => {
  /*
   * The setup above makes tenancy publish real events that the live subscriptions apply
   * asynchronously (and redeliver on conflict). These tests call the handlers directly, so they
   * work on their own team / staff / user / season ids: nothing else writes those rows, and a late
   * real delivery can neither race an insert nor overwrite what a handler just wrote.
   */
  const gTeamId = newPublicId("team");
  const gStaffId = newPublicId("staff");
  const gUserId = newPublicId("user");
  const gSeasonId = newPublicId("season");
  let ghost: TeamSnapshotV1;

  beforeAll(async () => {
    const real = (await tenancy.structureTeams({ authData: owner })).teams[0]!;
    ghost = {
      ...real,
      teamId: gTeamId,
      season: real.season && { ...real.season, id: gSeasonId },
      coaches: real.coaches.map((c) => ({ ...c, staffId: gStaffId, userId: gUserId })),
    };
  });

  it("people, scheduling, development, competition and reports upsert the team; a stale revision is dropped", async () => {
    const snap = ghost;
    const msg = teamMsg(snap, 5);
    for (const h of [peopleTeam, schedulingTeam, devTeam, competitionTeam, reportsTeam]) {
      await h(msg);
      await h(msg); // redelivery
    }
    const t = { tenantID: tenantId };
    const ref = await withTenant(await peopleOrm(), t, (em) =>
      em.findOne(TeamRefRow, { id: gTeamId as never }, { filters: { scope: false } }),
    );
    expect(ref).toMatchObject({
      name: "U10 Boys",
      seasonName: "2026/27",
      branchName: "Downtown",
      capacity: 18,
      structureRevision: 5,
    });
    expect(ref?.ageRule?.maxAge).toBe(10);
    expect(ref?.coachUserIds).toEqual([gUserId]);
    const sch = await withTenant(await schedulingOrm(), t, (em) =>
      em.findOne(TeamRow, { id: gTeamId as never }, { filters: { scope: false } }),
    );
    expect(sch).toMatchObject({
      level: "Development",
      coachStaffIds: [gStaffId],
      branchName: "Downtown",
    });
    expect(
      await withTenant(await devOrm(), t, (em) =>
        em.findOne(DevTeamRow, { id: gTeamId as never }, { filters: { scope: false } }),
      ),
    ).toMatchObject({ seasonName: "2026/27", level: "Development" });
    expect(
      await withTenant(await competitionOrm(), t, (em) =>
        em.findOne(CompTeamRow, { id: gTeamId as never }, { filters: { scope: false } }),
      ),
    ).toMatchObject({ name: "U10 Boys" });
    expect(
      await withTenant(await reportsOrm(), t, (em) =>
        em.findOne(RptTeamRow, { id: gTeamId as never }, { filters: { scope: false } }),
      ),
    ).toMatchObject({
      capacity: 18,
      coaches: [{ id: gStaffId, name: "Omar Head", title: "Head coach" }],
    });

    // An older revision redelivered late never wins (people / scheduling hold revisions).
    await peopleTeam(teamMsg({ ...snap, name: "Old name" }, 3));
    await schedulingTeam(teamMsg({ ...snap, name: "Old name" }, 3));
    expect(
      (
        await withTenant(await peopleOrm(), t, (em) =>
          em.findOne(TeamRefRow, { id: gTeamId as never }, { filters: { scope: false } }),
        )
      )?.name,
    ).toBe("U10 Boys");
    expect(
      (
        await withTenant(await schedulingOrm(), t, (em) =>
          em.findOne(TeamRow, { id: gTeamId as never }, { filters: { scope: false } }),
        )
      )?.name,
    ).toBe("U10 Boys");
  });

  it("season, age-rule and window messages patch people's team row; season patches development", async () => {
    const t = { tenantID: tenantId };
    const at = new Date().toISOString();
    await onSeasonChanged({
      version: 1,
      dedupeKey: "s1",
      tenantId,
      season: {
        id: gSeasonId,
        name: "2026/27 (closed)",
        status: "closed",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
      },
      teamIds: [gTeamId],
      occurredAt: at,
    });
    await devSeason({
      version: 1,
      dedupeKey: "s1",
      tenantId,
      season: {
        id: gSeasonId,
        name: "2026/27 (closed)",
        status: "closed",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
      },
      teamIds: [gTeamId],
      occurredAt: at,
    });
    await onAgeRuleChanged({
      version: 1,
      dedupeKey: "a1",
      tenantId,
      teamId: gTeamId,
      revision: 6,
      ageRule: null,
      occurredAt: at,
    });
    await onWindowChanged({
      version: 1,
      dedupeKey: "w1",
      tenantId,
      teamId: gTeamId,
      revision: 7,
      registrationWindow: null,
      occurredAt: at,
    });
    const ref = await withTenant(await peopleOrm(), t, (em) =>
      em.findOne(TeamRefRow, { id: gTeamId as never }, { filters: { scope: false } }),
    );
    expect(ref).toMatchObject({
      seasonName: "2026/27 (closed)",
      seasonStatus: "closed",
      ageRule: null,
      registrationWindow: null,
      structureRevision: 7,
    });
    expect(
      (
        await withTenant(await devOrm(), t, (em) =>
          em.findOne(DevTeamRow, { id: gTeamId as never }, { filters: { scope: false } }),
        )
      )?.seasonName,
    ).toBe("2026/27 (closed)");
  });

  it("staff-changed feeds safety (staff), calendar-sync + scheduling (user ↔ staff) and reports (name + e-mail)", async () => {
    const msg: StaffChangedV1 = {
      version: 1,
      dedupeKey: "st1",
      tenantId,
      kind: "saved",
      revision: 1,
      staff: {
        staffId: gStaffId,
        userId: gUserId,
        name: "Omar Head",
        title: "Head coach",
        email: "omar@example.test",
        office: false,
        teamIds: [gTeamId],
        status: "active",
      },
      occurredAt: new Date().toISOString(),
    };
    for (const h of [safetyStaff, calendarStaff, schedulingStaff, reportsStaff]) {
      await h(msg);
      await h(msg);
    }
    const t = { tenantID: tenantId };
    expect(
      await withTenant(await safetyOrm(), t, (em) =>
        em.findOne(StaffRow, { id: gStaffId as never }),
      ),
    ).toMatchObject({
      userId: gUserId,
      teamIds: [gTeamId],
    });
    expect(
      await withTenant(await calendarOrm(), t, (em) =>
        em.find(StaffLinkRow, { staffId: gStaffId as never }),
      ),
    ).toHaveLength(1);
    expect(
      await withTenant(await schedulingOrm(), t, (em) =>
        em.find(PersonLinkRow, { userId: gUserId as never, relation: "staff" }),
      ),
    ).toHaveLength(1);
    expect(
      await withTenant(await reportsOrm(), t, (em) =>
        em.findOne(RptPersonRow, { userId: gUserId as never }),
      ),
    ).toMatchObject({ name: "Omar Head", email: "omar@example.test" });

    // Leaving drops the links.
    const left = {
      ...msg,
      dedupeKey: "st2",
      kind: "left" as const,
      staff: { ...msg.staff, status: "left", teamIds: [] },
    };
    await calendarStaff(left);
    await schedulingStaff(left);
    expect(
      await withTenant(await calendarOrm(), t, (em) =>
        em.find(StaffLinkRow, { staffId: gStaffId as never }),
      ),
    ).toHaveLength(0);
    expect(
      await withTenant(await schedulingOrm(), t, (em) =>
        em.find(PersonLinkRow, { userId: gUserId as never, relation: "staff" }),
      ),
    ).toHaveLength(0);
  });
});
