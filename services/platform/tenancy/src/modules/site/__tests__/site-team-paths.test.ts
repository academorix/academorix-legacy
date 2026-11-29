import { fromPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";

/*
 * Where each chosen team sits (wave 3g, the website's offers): paths only, for the academy a host
 * resolved to, never another's, never a name.
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "Downtown ZZ" },
    { authData: owner },
  );
  const node = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "team", parentId: branch.id, name: "U10 ZZ" },
    { authData: owner },
  );
  return {
    ...t,
    branch: branch.path,
    team: toPublicId("team", fromPublicId("scope", node.id)),
    teamPath: node.path,
    branchRef: branch.id,
  };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("stpa");
  B = await academy("stpb");
});

describe("siteTeamPaths", () => {
  it("answers a chosen team's path and nothing else", async () => {
    const r = await tenancy.siteTeamPaths({ tenantId: A.tenantId, refs: [A.team] });
    expect(r).toEqual({ teams: [{ ref: A.team, path: A.teamPath }] });
    expect(A.teamPath.startsWith(`${A.branch}.`)).toBe(true);
    expect(JSON.stringify(r)).not.toContain("ZZ");
  });

  it("only a team: a branch ref, a malformed ref or another academy's team gives nothing", async () => {
    const r = await tenancy.siteTeamPaths({
      tenantId: A.tenantId,
      refs: [A.branchRef, "tea_", "../x", B.team],
    });
    expect(r).toEqual({ teams: [] });
    expect(await tenancy.siteTeamPaths({ tenantId: B.tenantId, refs: [A.team] })).toEqual({
      teams: [],
    });
    expect(await tenancy.siteTeamPaths({ tenantId: A.tenantId, refs: [] })).toEqual({ teams: [] });
  });
});
