import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { iam, tenancy } from "~encore/clients";

import { testSlug } from "../../../../../../lib/testing";
import type {
  TeamChangedV1,
  TeamCoachV1,
  TeamSnapshotV1,
} from "../../../../../tenancy/src/infra/topics";
import { onTeamCoachesChanged, planCoachGrants, wantedCoaches } from "../services/team-coaches";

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
