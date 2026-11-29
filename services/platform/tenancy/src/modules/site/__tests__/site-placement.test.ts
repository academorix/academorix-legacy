import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * Where a team runs, for an academy website's sport and branch filters (sites revamp, content
 * contract §1): the sport key, the nearest live branch above the team and its age band. Keys, a
 * branch ref and two numbers only; another academy's tenant gets nothing.
 */

const SENTINEL = "ZZSENTINELzz";

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} ${SENTINEL} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = async (name: string) =>
    tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name },
      { authData: owner },
    );
  const team = async (parentId: string, name: string, sportKey: string, ages: boolean) => {
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId, name },
      { authData: owner },
    );
    const teamId = toPublicId("team", fromPublicId("scope", node.id));
    await tenancy.saveTeam(
      {
        teamId,
        name: `${name} ${SENTINEL}`,
        sportKey,
        ageGroup: `U10 ${SENTINEL}`,
        level: "development",
        capacity: 12,
        status: "active",
        seasonId: null,
        ageRule: ages ? { cutoff: "2026-09-01", minAge: 8, maxAge: 10 } : null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      { authData: owner },
    );
    return teamId;
  };
  const downtown = await branch(`Downtown ${SENTINEL}`);
  const marina = await branch(`Marina ${SENTINEL}`);
  const juniors = await team(downtown.id, "Juniors", "football", true);
  const swim = await team(marina.id, "Swim", "swimming", false);
  const open = await team(t.rootScopeId, "Open", "football", true);
  return { ...t, owner, downtown, marina, juniors, swim, open };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("spa");
  B = await academy("spb");
});

describe("tenancy siteTeamPlaces", () => {
  it("sport, branch and ages of each named team, in the order asked, nothing else", async () => {
    const { teams } = await tenancy.siteTeamPlaces({
      tenantId: A.tenantId,
      refs: [A.swim, A.juniors],
    });
    expect(teams).toEqual([
      {
        ref: A.swim,
        sports: ["swimming"],
        branchRef: A.marina.id,
        branchName: `Marina ${SENTINEL}`,
        minAge: null,
        maxAge: null,
      },
      {
        ref: A.juniors,
        sports: ["football"],
        branchRef: A.downtown.id,
        branchName: `Downtown ${SENTINEL}`,
        minAge: 8,
        maxAge: 10,
      },
    ]);
    // The branch name is the one staff-view field (the Teams page of the editor); the team's own
    // name and age group are not in the read at all.
    expect(JSON.stringify(teams.map(({ branchName: _name, ...rest }) => rest))).not.toContain(
      SENTINEL,
    );
  });

  it("a team under no branch has none", async () => {
    const { teams } = await tenancy.siteTeamPlaces({ tenantId: A.tenantId, refs: [A.open] });
    expect(teams).toEqual([
      {
        ref: A.open,
        sports: ["football"],
        branchRef: null,
        branchName: null,
        minAge: 8,
        maxAge: 10,
      },
    ]);
  });

  it("another academy's tenant, unknown and malformed refs get nothing", async () => {
    const { teams } = await tenancy.siteTeamPlaces({
      tenantId: B.tenantId,
      refs: [A.juniors, newPublicId("team"), "tea_bad", A.downtown.id],
    });
    expect(teams).toEqual([]);
    expect((await tenancy.siteTeamPlaces({ tenantId: A.tenantId, refs: [] })).teams).toEqual([]);
  });

  it("an archived branch is no branch", async () => {
    const C = await academy("spc");
    // A branch with active teams can't be archived: a fresh branch whose one team goes first.
    const lone = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: C.rootScopeId, name: "Lone" },
      { authData: C.owner },
    );
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: lone.id, name: "Lone team" },
      { authData: C.owner },
    );
    const teamId = toPublicId("team", fromPublicId("scope", node.id));
    await tenancy.saveTeam(
      {
        teamId,
        name: "Lone team",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 12,
        status: "active",
        seasonId: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [],
      },
      { authData: C.owner },
    );
    expect(
      (await tenancy.siteTeamPlaces({ tenantId: C.tenantId, refs: [teamId] })).teams[0]?.branchRef,
    ).toBe(lone.id);
    await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "teams", ids: [teamId] },
      { authData: C.owner },
    );
    const r = await tenancy.archiveStructure(
      { idempotencyKey: idem(), resource: "branches", ids: [lone.id] },
      { authData: C.owner },
    );
    expect(r.failed).toEqual([]);
    expect(
      (await tenancy.siteTeamPlaces({ tenantId: C.tenantId, refs: [teamId] })).teams[0]?.branchRef,
    ).toBeNull();
  });
});
