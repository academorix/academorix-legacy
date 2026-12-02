import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";

/*
 * ACA-1372 (CTO ruling 27 Nov, final 2 Dec): staff under 18 and volunteers never see medical,
 * safeguarding or payroll data. iam keeps the standing safety pushes (`setStaffLimits`) with the
 * member's grants version and strips those permissions on the resolve path behind AuthData, so no
 * role implies them; `createGrant` refuses to give one outright. Per academy: a limit in one
 * academy never touches the member's grants in another (tenant isolation).
 */

async function provision(label: string) {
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
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

type Academy = Awaited<ReturnType<typeof provision>>;

async function member(t: Academy, userId: string): Promise<void> {
  await identity.addMembership({
    userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
}

const give = (t: Academy, subjectUserId: string, over: { role?: string; permission?: string }) =>
  iam.createGrant(
    { idempotencyKey: idem(), subjectUserId, scopeId: t.rootScopeId, ...over },
    { authData: t.owner },
  );

const keys = async (t: Academy, userID: string) => {
  const r = await iam.resolve({ userID, tenantID: t.tenantId });
  return {
    roles: r.grants.map((g) => g.role).filter(Boolean),
    permissions: r.grants.map((g) => g.permission).filter((p): p is string => !!p),
  };
};

const limitedKey = (p: string) =>
  p.startsWith("medical.") ||
  p.startsWith("payroll.") ||
  p === "safeguarding.cases.read" ||
  p === "safeguarding.cases.manage" ||
  p === "messages.oversee";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await provision("limitsa");
  B = await provision("limitsb");
});

describe("a limited member's grants", () => {
  it("under 18: a coach keeps coaching, but no medical, safeguarding or payroll key reaches AuthData", async () => {
    const u = newPublicId("user");
    await member(A, u);
    await give(A, u, { role: "coach" });
    expect((await keys(A, u)).roles).toEqual(["coach"]);

    const set = await iam.setStaffLimits(
      { userId: u, volunteer: false, adultOn: inDays(200) },
      { authData: A.owner },
    );
    expect(set.limited).toBe(true);
    const k = await keys(A, u);
    expect(k.roles).toEqual([]);
    expect(k.permissions.length).toBeGreaterThan(0);
    expect(k.permissions.filter(limitedKey)).toEqual([]);
  });

  it("a volunteer given the safeguarding lead role reads no case", async () => {
    const u = newPublicId("user");
    await member(A, u);
    await iam.setStaffLimits({ userId: u, volunteer: true, adultOn: null }, { authData: A.owner });
    // The role itself is refused outright for a limited member.
    expect(await code(give(A, u, { role: "dsl" }))).toBe("failed_precondition");
    expect((await keys(A, u)).permissions).not.toContain("safeguarding.cases.read");
  });

  it("createGrant refuses payroll, medical and finance outright; ordinary access is still given", async () => {
    const u = newPublicId("user");
    await member(A, u);
    await iam.setStaffLimits({ userId: u, volunteer: true, adultOn: null }, { authData: A.owner });
    for (const over of [{ permission: "payroll.view" }, { role: "medical" }, { role: "finance" }])
      expect(await code(give(A, u, over))).toBe("failed_precondition");
    expect((await give(A, u, { permission: "people.view" })).status).toBe("active");
    // A coach role is given: its on-duty medical card is dropped on resolve, not refused.
    expect((await give(A, u, { role: "coach" })).status).toBe("active");
  });

  it("the 18th birthday lifts the limit without a write", async () => {
    const u = newPublicId("user");
    await member(A, u);
    await give(A, u, { role: "coach" });
    await iam.setStaffLimits(
      { userId: u, volunteer: false, adultOn: inDays(0) },
      { authData: A.owner },
    );
    expect((await keys(A, u)).roles).toEqual(["coach"]);
  });

  it("an invalid standing is refused", async () => {
    expect(
      await code(
        iam.setStaffLimits(
          { userId: newPublicId("user"), volunteer: false, adultOn: "2027/01/01" },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("tenant isolation", () => {
  it("a limit in academy A leaves the same person's grants in academy B as given", async () => {
    const u = newPublicId("user");
    await member(A, u);
    await member(B, u);
    await give(B, u, { role: "finance" });
    await iam.setStaffLimits({ userId: u, volunteer: true, adultOn: null }, { authData: A.owner });
    expect((await keys(B, u)).roles).toEqual(["finance"]);
    // And B's own limit never reaches A.
    const v = newPublicId("user");
    await member(A, v);
    await member(B, v);
    await give(A, v, { role: "finance" });
    await iam.setStaffLimits({ userId: v, volunteer: true, adultOn: null }, { authData: B.owner });
    expect((await keys(A, v)).roles).toEqual(["finance"]);
  });
});
