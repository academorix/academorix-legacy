import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import { testSlug } from "#lib/testing";
import type {
  TeamChangedV1,
  TeamCoachV1,
  TeamSnapshotV1,
} from "../../../../../tenancy/src/infra/topics";
import { GrantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  onTeamCoachesChanged,
  planCoachGrants,
  recordCoachSync,
  wantedCoaches,
} from "../services/team-coaches.service";

const coach = (userId: string | null, role: TeamCoachV1["role"]): TeamCoachV1 => ({
  staffId: newPublicId("staff"),
  userId,
  name: "Coach",
  title: "Coach",
  role,
});

describe("planCoachGrants", () => {
  const g = (id: string, subjectUserId: string, role: string) =>
    ({ id, subjectUserId, role }) as never;

  it("gives missing grants and keeps matching ones", () => {
    const plan = planCoachGrants(
      new Map([
        ["u1", "head_coach"],
        ["u2", "coach"],
      ]),
      [],
      [g("g1", "u1", "head_coach")],
      false,
    );
    expect(plan.revoke).toEqual([]);
    expect(plan.give).toEqual([{ userId: "u2", role: "coach" }]);
  });

  it("revokes a coach removed on the team page, never one the page never listed", () => {
    const plan = planCoachGrants(
      new Map(),
      ["u1"],
      [g("g1", "u1", "coach"), g("g2", "invitee", "coach")],
      false,
    );
    expect(plan.revoke.map((x) => x.id)).toEqual(["g1"]);
  });

  it("swaps the grant on a role change and revokes everything on an archived team", () => {
    const swap = planCoachGrants(
      new Map([["u1", "coach"]]),
      ["u1"],
      [g("g1", "u1", "head_coach")],
      false,
    );
    expect(swap.revoke.map((x) => x.id)).toEqual(["g1"]);
    expect(swap.give).toEqual([{ userId: "u1", role: "coach" }]);

    const archived = planCoachGrants(
      new Map(),
      [],
      [g("g1", "u1", "coach"), g("g2", "x", "coach")],
      true,
    );
    expect(archived.revoke).toHaveLength(2);
    expect(archived.give).toEqual([]);
  });

  it("skips coaches without a login and keeps the stronger role for a duplicate", () => {
    const w = wantedCoaches({
      status: "active",
      coaches: [coach(null, "coach"), coach("u1", "head_coach"), coach("u1", "assistant")],
    } as TeamSnapshotV1);
    expect([...w]).toEqual([["u1", "head_coach"]]);
  });
});

describe("iam ← tenancy.team-changed", () => {
  it("grants coaches on the team node, revokes removed ones, ignores stale revisions, clears on archive", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Team coach group",
      slug: testSlug("teamcoach"),
      name: "Team coach academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const head = newPublicId("user");
    const assistant = newPublicId("user");
    const teamId = newPublicId("team");
    const team = (coaches: TeamCoachV1[], status = "active"): TeamSnapshotV1 =>
      ({
        teamId,
        scopeId: toPublicId("scope", fromPublicId("team", teamId)), // a team shares its node's uuid
        scopePath: `${t.rootPath}.u10`,
        status,
        coaches,
      }) as TeamSnapshotV1;
    const msg = (revision: number, snap: TeamSnapshotV1): TeamChangedV1 => ({
      version: 1,
      dedupeKey: `team:${teamId}:${revision}`,
      tenantId: t.tenantId,
      kind: snap.status === "archived" ? "archived" : "updated",
      revision,
      team: snap,
      occurredAt: new Date().toISOString(),
    });
    const roles = async (userID: string) =>
      (await iam.resolve({ userID, tenantID: t.tenantId })).grants.map((x) => [
        x.role,
        x.scopePath,
      ]);

    const both = msg(1, team([coach(head, "head_coach"), coach(assistant, "assistant")]));
    await onTeamCoachesChanged(both);
    await onTeamCoachesChanged(both); // redelivery
    expect(await roles(head)).toEqual([["head_coach", `${t.rootPath}.u10`]]);
    expect(await roles(assistant)).toEqual([["coach", `${t.rootPath}.u10`]]);

    // Assistant removed on the team page → revoked; a late revision 1 doesn't bring it back.
    await onTeamCoachesChanged(msg(2, team([coach(head, "head_coach")])));
    await onTeamCoachesChanged({ ...both, dedupeKey: "late" });
    expect(await roles(assistant)).toEqual([]);
    expect(await roles(head)).toHaveLength(1);

    // Archived team → no coach keeps the node.
    await onTeamCoachesChanged(msg(3, team([coach(head, "head_coach")], "archived")));
    expect(await roles(head)).toEqual([]);
  });
});

describe("ACA-683: team_coach_sync keeps the previous coaches as written", () => {
  it("a removed coach loses the grant, the kept coach and another user's grant are untouched, odd logins stay one element", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Coach literal group",
      slug: testSlug("coachlit"),
      name: "Coach literal academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const tenantUuid = fromPublicId("tenant", t.tenantId);
    const removed = newPublicId("user");
    const kept = newPublicId("user");
    const invitee = newPublicId("user");
    const teamId = newPublicId("team");
    const scopeId = toPublicId("scope", fromPublicId("team", teamId));
    const scopePath = `${t.rootPath}.u12`;
    const msg = (revision: number, coaches: TeamCoachV1[]): TeamChangedV1 => ({
      version: 1,
      dedupeKey: `team:${teamId}:${revision}`,
      tenantId: t.tenantId,
      kind: "updated",
      revision,
      team: { teamId, scopeId, scopePath, status: "active", coaches } as TeamSnapshotV1,
      occurredAt: new Date().toISOString(),
    });
    const orm = await getOrm();
    const ctx = { tenantID: t.tenantId };
    const grantsOn = () =>
      withTenant(orm, ctx, (em) =>
        em.find(GrantRow, { scopeId: scopeId as never }, { orderBy: { id: "asc" } }),
      );
    const syncList = () =>
      withTenant(orm, ctx, async (em) => {
        const [r] = await em.execute<{ user_ids: string[] }[]>(
          "SELECT user_ids FROM team_coach_sync WHERE tenant_id = ?::uuid AND team_id = ?",
          [tenantUuid, teamId],
        );
        return r?.user_ids;
      });

    // Another user's coach grant on the same team that the team page never listed (an invite's).
    const now = new Date();
    await withTenant(orm, ctx, async (em) => {
      em.create(GrantRow, {
        id: newPublicId("grant"),
        tenantId: t.tenantId as never,
        scopeId: scopeId as never,
        scopePath,
        subjectUserId: invitee as never,
        role: "coach",
        permission: null,
        conditions: [],
        startsAt: null,
        expiresAt: null,
        note: "Invite",
        createdBy: null,
        createdAt: now,
        updatedAt: now,
        revokedAt: null,
        revokedBy: null,
      });
      await em.flush();
    });

    await onTeamCoachesChanged(msg(1, [coach(removed, "head_coach"), coach(kept, "assistant")]));
    const before = await grantsOn();
    const keptGrant = before.find((g) => g.subjectUserId === kept && !g.revokedAt)!;
    const inviteGrant = before.find((g) => g.subjectUserId === invitee)!;
    expect(keptGrant.role).toBe("coach");
    expect(before.find((g) => g.subjectUserId === removed && !g.revokedAt)?.role).toBe(
      "head_coach",
    );
    expect(await syncList()).toEqual([removed, kept]);

    // A previous-coaches list holding logins with " , } \ and a space, and one with a comma
    // that the unquoted literal split into a second "previous coach": the invitee.
    const odd = 'usr_a"b,c}d\\e f';
    const smuggled = `usr_zz,${invitee}`;
    await withTenant(orm, ctx, (em) =>
      recordCoachSync(em, tenantUuid, teamId, 1, [removed, kept, smuggled, odd], now),
    );
    expect(await syncList()).toEqual([removed, kept, smuggled, odd]);

    // The team page drops the head coach and keeps the assistant.
    await onTeamCoachesChanged(msg(2, [coach(kept, "assistant")]));
    const after = await grantsOn();
    const byId = (id: string) => after.find((g) => g.id === id)!;
    expect(
      after.filter((g) => g.subjectUserId === removed).every((g) => g.revokedAt !== null),
    ).toBe(true);
    expect(byId(keptGrant.id)).toMatchObject({ revokedAt: null, role: "coach" });
    expect(byId(inviteGrant.id)).toMatchObject({ revokedAt: null, role: "coach" });
    expect(after.filter((g) => g.subjectUserId === kept)).toHaveLength(1);
    expect(await syncList()).toEqual([kept]);
  });
});
