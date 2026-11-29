import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { recordChanged, type RecordChangedV1 } from "../../../live/src/infra/topics";

/*
 * Row 15.26: tenancy publishes `record-changed` v1 (ids only) after sport, season-rule, branch
 * notes and staff writes, so console tables refresh live. A refused write or a replay publishes
 * nothing; no message carries a name.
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
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "region", "branch", "team"] },
  });
  return {
    ...t,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "Olivia" }),
    coach: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)], name: "Cal" }),
  };
}

let A: Awaited<ReturnType<typeof academy>>;
let seasonId: string;
let staffId: string;
let branchId: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let spy: any;

const sent = (resource: string): RecordChangedV1[] =>
  spy.mock.calls
    .map((c: [RecordChangedV1]) => c[0])
    .filter((m: RecordChangedV1) => m.resource === resource);

beforeAll(async () => {
  A = await academy("tlp");
  const as = { authData: A.owner };
  const structure = await tenancy.adminStructure(as);
  const branch = await tenancy.upsertBranch(
    {
      idempotencyKey: idem(),
      organizationScopeId: structure.organizations[0]!.organization.scopeId,
      regionId: structure.regions[0]!.id,
      name: "Downtown",
      address: "Al Wasl Rd",
      city: "Dubai",
      sports: ["football"],
      capacity: 120,
      facilities: [],
    },
    as,
  );
  branchId = branch.scopeId;
  staffId = (
    await tenancy.saveStaff(
      { userId: null, name: "Omar Head", title: "Head coach", email: "omar.lp@example.test" },
      as,
    )
  ).staffId;
  seasonId = (
    await tenancy.createSeason(
      {
        idempotencyKey: idem(),
        name: "2026/27",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      as,
    )
  ).id;
});

beforeEach(() => {
  spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
});

afterEach(() => {
  spy.mockRestore();
});

describe("live-publish: tenancy (row 15.26)", () => {
  it("setSportEnabled publishes sport update at the tenant root; a replay publishes nothing", async () => {
    const input = { idempotencyKey: idem(), sportKey: "tennis", enabled: true };
    await tenancy.setSportEnabled(input, { authData: A.owner });
    expect(sent("sport")).toEqual([
      expect.objectContaining({
        version: 1,
        tenantId: A.tenantId,
        scopePath: A.rootPath,
        resource: "sport",
        id: "tennis",
        op: "update",
      }),
    ]);
    spy.mockClear();
    await tenancy.setSportEnabled(input, { authData: A.owner });
    expect(sent("sport")).toEqual([]);
  });

  it("setSportTerminology publishes sport update", async () => {
    await tenancy.setSportTerminology(
      { idempotencyKey: idem(), sportKey: "football", terminology: {} },
      { authData: A.owner },
    );
    expect(sent("sport").map((m) => m.id)).toEqual(["football"]);
  });

  it("a refused write publishes nothing", async () => {
    await expect(
      tenancy.setSportEnabled(
        { idempotencyKey: idem(), sportKey: "tennis", enabled: false },
        { authData: A.coach },
      ),
    ).rejects.toThrow();
    expect(spy).not.toHaveBeenCalled();
  });

  it("registration windows and age rules publish create, then update on edit", async () => {
    const as = { authData: A.owner };
    const rule = await tenancy.upsertAgeRule(
      { idempotencyKey: idem(), seasonId, ageGroup: "U12", minAge: 10, maxAge: 11 },
      as,
    );
    expect(sent("age_rule")).toEqual([
      expect.objectContaining({ id: rule.id, op: "create", scopePath: A.rootPath }),
    ]);
    spy.mockClear();
    await tenancy.upsertAgeRule(
      { idempotencyKey: idem(), seasonId, ruleId: rule.id, ageGroup: "U12", minAge: 9, maxAge: 11 },
      as,
    );
    expect(sent("age_rule")).toEqual([expect.objectContaining({ id: rule.id, op: "update" })]);

    spy.mockClear();
    const w = await tenancy.upsertRegistrationWindow(
      {
        idempotencyKey: idem(),
        seasonId,
        name: "Early bird",
        opensAt: "2026-06-01T00:00:00.000Z",
        closesAt: "2026-08-15T00:00:00.000Z",
        capacity: null,
        scope: { kind: "season" as const },
      },
      as,
    );
    expect(sent("registration_window")).toEqual([
      expect.objectContaining({ id: w.id, op: "create", scopePath: A.rootPath }),
    ]);
  });

  it("branch notes publish scope update at the branch path", async () => {
    await tenancy.saveBranchNotes(
      { idempotencyKey: idem(), branchId, notes: "Gate code changes Monday" },
      { authData: A.owner },
    );
    const [m] = sent("scope");
    expect(m).toMatchObject({ id: branchId, op: "update" });
    expect(m!.scopePath.startsWith(A.rootPath)).toBe(true);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Gate code");
  });

  it("updateStaff publishes staff update with ids only; same values publish nothing", async () => {
    const input = { idempotencyKey: idem(), staffId, name: "Omar Haddad", title: "coach" };
    await tenancy.updateStaff(input, { authData: A.owner });
    expect(sent("staff")).toEqual([
      expect.objectContaining({ id: staffId, op: "update", scopePath: A.rootPath }),
    ]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Omar");
    spy.mockClear();
    await tenancy.updateStaff({ ...input, idempotencyKey: idem() }, { authData: A.owner });
    expect(sent("staff")).toEqual([]);
  });

  it("saveTenantTheme (reset) publishes theme update at the tenant root", async () => {
    await tenancy.saveTenantTheme({ idempotencyKey: idem(), theme: null }, { authData: A.owner });
    expect(sent("theme")).toEqual([
      expect.objectContaining({ id: A.tenantId, op: "update", scopePath: A.rootPath }),
    ]);
  });

  it("saveBillingRegion publishes region create, then update on edit", async () => {
    const as = { authData: A.owner };
    const input = {
      name: "Saudi Arabia",
      currency: "SAR",
      locale: "ar-SA",
      timezone: "Asia/Riyadh",
      taxBps: 1500,
      countries: ["SA"],
    };
    await tenancy.saveBillingRegion({ idempotencyKey: idem(), ...input }, as);
    const [created] = sent("region");
    expect(created).toMatchObject({ op: "create", scopePath: A.rootPath });
    spy.mockClear();
    await tenancy.saveBillingRegion(
      { idempotencyKey: idem(), ...input, id: created!.id, taxBps: 1000 },
      as,
    );
    expect(sent("region")).toEqual([expect.objectContaining({ id: created!.id, op: "update" })]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Saudi");
  });
});
