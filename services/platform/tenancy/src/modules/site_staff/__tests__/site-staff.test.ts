import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { firstNameOf } from "../actions/site-staff";

/*
 * The website's staff read (sites revamp, content contract §4): first name, user id and the sport
 * keys of the active teams a chosen staff member coaches. Leavers, records without an account,
 * another academy's refs and every free-text field (email, title, the rest of the name) never come
 * back; the academy's order is kept. The editor's choice check needs `structure.view`.
 */

const SENTINEL = "ZZSENTINELzz";
const as = (a: AuthData) => ({ authData: a });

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
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "North" },
    as(owner),
  );
  const staff = async (name: string, userId: string | null = newPublicId("user")) =>
    (
      await tenancy.saveStaff(
        { userId, name, title: `coach ${SENTINEL}`, email: `${SENTINEL}@example.test` },
        as(owner),
      )
    ).staffId;
  const team = async (
    name: string,
    sportKey: string,
    coaches: string[],
    status: "active" | "archived" = "active",
  ) => {
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: branch.id, name },
      as(owner),
    );
    await tenancy.saveTeam(
      {
        teamId: toPublicId("team", fromPublicId("scope", node.id)),
        name: `${name} ${SENTINEL}`,
        sportKey,
        ageGroup: "U10",
        level: "development",
        capacity: 12,
        status,
        seasonId: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: coaches.map((staffId) => ({ staffId, role: "head_coach" as const })),
      },
      as(owner),
    );
  };
  return { ...t, owner, staff, team };
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("ssa");
  B = await academy("ssb");
});

describe("siteStaff", () => {
  it("first name, user id and the sports of active teams only, in the academy's order", async () => {
    const userId = newPublicId("user");
    const sara = await A.staff(`Sara Haddad ${SENTINEL}`, userId);
    const omar = await A.staff("Omar Khalil");
    await A.team("U10 Lions", "football", [sara]);
    await A.team("Dolphins", "swimming", [sara, omar]);
    await A.team("U12 Lions", "football", [sara]);
    await A.team("Old squad", "tennis", [sara], "archived");
    const { staff } = await tenancy.siteStaff({ tenantId: A.tenantId, refs: [omar, sara] });
    expect(staff.map((s) => s.ref)).toEqual([omar, sara]);
    expect(staff[1]).toEqual({
      ref: sara,
      userId,
      firstName: "Sara",
      sports: ["football", "swimming"],
    });
    expect(staff[0]!.sports).toEqual(["swimming"]);
    expect(JSON.stringify(staff)).not.toContain(SENTINEL);
    expect(JSON.stringify(staff)).not.toContain("example.test");
  });

  it("a leaver, a record without an account and a stray ref never come back", async () => {
    const left = await A.staff("Lina Left");
    await tenancy.saveStaff(
      { staffId: left, userId: null, name: "Lina Left", title: "coach", status: "left" },
      as(A.owner),
    );
    const noAccount = await A.staff("Nadia NoLogin", null);
    const { staff } = await tenancy.siteStaff({
      tenantId: A.tenantId,
      refs: [left, noAccount, newPublicId("athlete"), "not-an-id"],
    });
    expect(staff).toEqual([]);
  });

  it("another academy's tenant gets nothing for A's refs", async () => {
    const sara = await A.staff("Sara Other");
    expect((await tenancy.siteStaff({ tenantId: B.tenantId, refs: [sara] })).staff).toEqual([]);
  });

  it("first names", () => {
    expect(firstNameOf("  Sara   Haddad ")).toBe("Sara");
    expect(firstNameOf("Omar")).toBe("Omar");
    expect(firstNameOf("")).toBe("");
  });
});

describe("siteStaffChoicesAllowed", () => {
  it("the owner may choose A's active staff; a family member and B's refs never", async () => {
    const sara = await A.staff("Sara Choice");
    const left = await A.staff("Lina Gone");
    await tenancy.saveStaff(
      { staffId: left, userId: null, name: "Lina Gone", title: "coach", status: "left" },
      as(A.owner),
    );
    const other = await B.staff("Bilal Elsewhere");
    const refs = [sara, left, other];
    expect((await tenancy.siteStaffChoicesAllowed({ refs }, as(A.owner))).allowed).toEqual([sara]);
    const guardian = authAs({ tenantID: A.tenantId, grants: [grant("guardian", A.rootPath)] });
    expect((await tenancy.siteStaffChoicesAllowed({ refs }, as(guardian))).allowed).toEqual([]);
  });

  it("structure.view must hold at the academy: one branch's grant gets nothing", async () => {
    const sara = await A.staff("Sara Branchless");
    const refs = [sara];
    const north = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Branch Only" },
      as(A.owner),
    );
    const manager = authAs({
      tenantID: A.tenantId,
      grants: [grant("branch_manager", north.path)],
    });
    expect((await tenancy.siteStaffChoicesAllowed({ refs }, as(manager))).allowed).toEqual([]);
    const admin = authAs({ tenantID: A.tenantId, grants: [grant("admin", A.rootPath)] });
    expect((await tenancy.siteStaffChoicesAllowed({ refs }, as(admin))).allowed).toEqual([sara]);
  });
});
