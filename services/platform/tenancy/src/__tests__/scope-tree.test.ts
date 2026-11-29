import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../lib/testing";

/*
 * The scope tree against the real handlers (ported from the retired fixture suite): what a
 * coach's snapshot shows, who may change the structure, moves that rewrite every path below,
 * placements the tenant's levels refuse, and level changes (preview, blocked, applied).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string, enabled: string[]) {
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
    scopeConfig: { enabled },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const node = (type: string, parentId: string, name: string) =>
    tenancy.saveScopeNode({ idempotencyKey: idem(), type, parentId, name }, { authData: owner });
  return { ...t, owner, node };
}

describe("a chain academy's tree", () => {
  let C: Awaited<ReturnType<typeof academy>>;
  let org1: { id: string; path: string };
  let org2: { id: string; path: string };
  let downtown: { id: string; path: string };
  let marina: { id: string; path: string };
  let u10: { id: string; path: string };

  beforeAll(async () => {
    C = await academy("chain", ["academy", "organization", "branch", "team"]);
    org1 = await C.node("organization", C.rootScopeId, "Elite Sport");
    org2 = await C.node("organization", C.rootScopeId, "Elite Racquets");
    downtown = await C.node("branch", org1.id, "Downtown");
    marina = await C.node("branch", org2.id, "Marina");
    u10 = await C.node("team", downtown.id, "U10");
  });

  it("a coach sees only the part of the tree they hold grants on", async () => {
    const coach = authAs({ tenantID: C.tenantId, grants: [grant("coach", u10.path)] });
    const s = await tenancy.context({ authData: coach });
    expect(s.grantedPaths).toEqual([u10.path]);
    expect(s.scopes.map((x) => x.id).sort()).toEqual(
      [C.rootScopeId, org1.id, downtown.id, u10.id].sort(),
    );
    expect(s.scopes.map((x) => x.id)).not.toContain(marina.id);
    expect(s.consoleRole).toBe("coach"); // the coach console, not the academy console
  });

  it("only owners and admins change the structure", async () => {
    const desk = authAs({ tenantID: C.tenantId, grants: [grant("front_desk", C.rootPath)] });
    expect(
      await code(
        tenancy.saveScopeNode(
          { idempotencyKey: idem(), type: "organization", parentId: C.rootScopeId, name: "X" },
          { authData: desk },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        tenancy.setScopeLevels(
          { idempotencyKey: idem(), config: { enabled: ["academy", "team"] }, dryRun: true },
          { authData: desk },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("refuses placements the levels don't allow", async () => {
    expect(await code(C.node("branch", downtown.id, "Nested"))).toBe("failed_precondition");
    expect(await code(C.node("region", C.rootScopeId, "GCC"))).toBe("failed_precondition");
  });

  it("moves and renames a node, rewriting every path below it", async () => {
    const moved = await tenancy.saveScopeNode(
      {
        idempotencyKey: idem(),
        id: downtown.id,
        type: "branch",
        parentId: org2.id,
        name: "Downtown Park",
      },
      { authData: C.owner },
    );
    expect(moved).toMatchObject({
      parentId: org2.id,
      path: `${org2.path}.downtown`,
      name: "Downtown Park",
    });
    const s = await tenancy.context({ authData: C.owner });
    expect(s.scopes.find((x) => x.id === u10.id)).toMatchObject({
      parentId: downtown.id,
      path: `${org2.path}.downtown.u10`,
    });
    expect(s.scopes.some((x) => x.path.startsWith(`${org1.path}.`))).toBe(false);
  });
});

describe("level changes", () => {
  it("a config that drops the leaf level is blocked: previewed, never applied", async () => {
    const S = await academy("lvlb", ["academy", "team"]);
    const config = { enabled: ["academy", "branch"] };
    const dry = await tenancy.setScopeLevels(
      { idempotencyKey: idem(), config, dryRun: true },
      { authData: S.owner },
    );
    expect(dry.applied).toBe(false);
    expect(dry.preview.blocked.length).toBeGreaterThan(0);
    expect(
      await code(
        tenancy.setScopeLevels(
          { idempotencyKey: idem(), config, dryRun: false },
          { authData: S.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("an unknown level is refused, even in a dry run", async () => {
    const S = await academy("lvlu", ["academy", "team"]);
    expect(
      await code(
        tenancy.setScopeLevels(
          { idempotencyKey: idem(), config: { enabled: ["galaxy"] }, dryRun: true },
          { authData: S.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("applies a level change: a single-venue academy gains a default branch holding its teams", async () => {
    const S = await academy("lvla", ["academy", "team"]);
    for (const name of ["Mini", "Juniors", "Performance"])
      await S.node("team", S.rootScopeId, name);
    const config = {
      enabled: ["academy", "branch", "team"],
      labels: { branch: { label: "Campus", pluralLabel: "Campuses" } },
    };
    const as = { authData: S.owner };
    const dry = await tenancy.setScopeLevels({ idempotencyKey: idem(), config, dryRun: true }, as);
    expect(dry.preview.created).toHaveLength(1);
    expect(dry.preview.moves).toHaveLength(3);
    expect(dry.snapshot.scopes.some((x) => x.type === "branch")).toBe(false);

    const done = await tenancy.setScopeLevels(
      { idempotencyKey: idem(), config, dryRun: false },
      as,
    );
    expect(done.applied).toBe(true);
    expect(done.snapshot.scopeConfig.labels?.branch?.label).toBe("Campus");
    const campus = done.snapshot.scopes.find((x) => x.type === "branch")!;
    expect(campus.path).toBe(`${S.rootPath}.main_campus`);
    const teams = done.snapshot.scopes.filter((x) => x.type === "team");
    expect(teams).toHaveLength(3);
    expect(teams.every((x) => x.parentId === campus.id)).toBe(true);
    expect(teams.every((x) => x.path.startsWith(`${campus.path}.`))).toBe(true);
  });
});
