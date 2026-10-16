import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { recordChanged, type RecordChangedV1 } from "../live/events";

/*
 * Live tables: tenancy's console writes (scope nodes, teams, seasons, sports, branch notes,
 * staff, billing regions, registration windows, age rules) each publish a `record-changed` v1
 * notice with ids only and the stored row's scope path. The test spies on the topic's publish.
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
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}

let A: Awaited<ReturnType<typeof academy>>;
let branchId: string;
let staffId: string;
let seasonId: string;

beforeAll(async () => {
  A = await academy("tlive");
  const as = { authData: A.owner };
  const board = await tenancy.adminStructure(as);
  const branch = await tenancy.upsertBranch(
    {
      idempotencyKey: idem(),
      organizationScopeId: board.organizations[0]!.organization.scopeId,
      regionId: board.regions[0]!.id,
      name: "Downtown",
      address: "Al Wasl Rd",
      city: "Dubai",
      sports: ["football"],
      capacity: 120,
      facilities: ["2 pitches"],
    },
    as,
  );
  branchId = branch.scopeId;
  staffId = (
    await tenancy.saveStaff(
      { userId: null, name: "Omar Head", title: "Head coach", email: "omar@example.test" },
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

describe("tenancy live publish", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any;
  beforeEach(() => {
    spy = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });
  afterEach(() => {
    spy.mockRestore();
  });
  const sent = (resource: string): RecordChangedV1[] =>
    spy.mock.calls
      .map((c: [RecordChangedV1]) => c[0])
      .filter((m: RecordChangedV1) => m.resource === resource);
  const as = () => ({ authData: A.owner });

  it("creating a team node publishes team create (+ scope activation)", async () => {
    const team = await tenancy.upsertTeam(
      {
        idempotencyKey: idem(),
        branchScopeId: branchId,
        seasonId,
        name: "U10 Lions",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 18,
        coaches: [{ staffId, role: "head_coach" }],
      },
      as(),
    );
    const msgs = sent("team");
    expect(msgs.length).toBeGreaterThan(0);
    expect(msgs.some((m) => m.id === team.id && m.op === "create")).toBe(true);
    for (const m of msgs) {
      expect(m).toMatchObject({ version: 1, tenantId: A.tenantId });
      expect(m.scopePath).toContain(A.rootPath);
    }
  });

  it("toggling a sport and its wording publish a sport update keyed by the sport", async () => {
    await tenancy.setSportEnabled(
      { idempotencyKey: idem(), sportKey: "karate", enabled: true },
      as(),
    );
    await tenancy.setSportTerminology(
      { idempotencyKey: idem(), sportKey: "football", terminology: { event: "Fixture" } },
      as(),
    );
    const msgs = sent("sport");
    expect(msgs.map((m) => m.id)).toEqual(["karate", "football"]);
    expect(msgs.every((m) => m.op === "update" && m.scopePath === A.rootPath)).toBe(true);
    // Wording is never in the notice.
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Fixture");
  });

  it("branch notes publish a scope update and never carry the text", async () => {
    await tenancy.saveBranchNotes(
      { branchId, idempotencyKey: idem(), notes: "Gate code at the desk" },
      as(),
    );
    const msgs = sent("scope");
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ id: branchId, op: "update", tenantId: A.tenantId });
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Gate code");
  });

  it("editing a staff member publishes a staff update; a no-op edit publishes nothing", async () => {
    const input = { idempotencyKey: idem(), staffId, name: "Omar Haddad", title: "coach" };
    await tenancy.updateStaff(input, as());
    expect(sent("staff")).toEqual([
      expect.objectContaining({ id: staffId, op: "update", tenantId: A.tenantId }),
    ]);
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Haddad");

    spy.mockClear();
    await tenancy.updateStaff({ ...input, idempotencyKey: idem() }, as());
    expect(sent("staff")).toHaveLength(0);
  });

  it("saving a billing region publishes region create, then update", async () => {
    const input = (over: Record<string, unknown> = {}) => ({
      idempotencyKey: idem(),
      name: "Saudi Arabia",
      currency: "SAR",
      locale: "ar-SA",
      timezone: "Asia/Riyadh",
      taxBps: 1500,
      countries: ["SA"],
      ...over,
    });
    const board = await tenancy.saveBillingRegion(input(), as());
    const created = sent("region");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ op: "create", tenantId: A.tenantId });
    // Ids only: no currency or tax rate in the notice.
    expect(JSON.stringify(created)).not.toContain("SAR");

    spy.mockClear();
    const id = created[0]!.id;
    expect(board.billingRegions.some((r) => r.region.id === id)).toBe(true);
    await tenancy.saveBillingRegion(input({ id, taxBps: 500 }), as());
    expect(sent("region")).toEqual([
      expect.objectContaining({ id, op: "update", tenantId: A.tenantId }),
    ]);
  });

  it("registration windows and age rules publish create then update", async () => {
    const w = await tenancy.upsertRegistrationWindow(
      {
        idempotencyKey: idem(),
        seasonId,
        name: "Early bird",
        opensAt: "2026-06-01T00:00:00Z",
        closesAt: "2026-08-01T00:00:00Z",
        capacity: 40,
        scope: { kind: "season" },
      },
      as(),
    );
    expect(sent("registration_window")).toEqual([
      expect.objectContaining({ id: w.id, op: "create", tenantId: A.tenantId }),
    ]);
    spy.mockClear();
    await tenancy.upsertRegistrationWindow(
      {
        idempotencyKey: idem(),
        seasonId,
        windowId: w.id,
        name: "Early bird",
        opensAt: "2026-06-01T00:00:00Z",
        closesAt: "2026-08-01T00:00:00Z",
        capacity: 60,
        scope: { kind: "season" },
      },
      as(),
    );
    expect(sent("registration_window")).toEqual([
      expect.objectContaining({ id: w.id, op: "update" }),
    ]);

    spy.mockClear();
    const rule = await tenancy.upsertAgeRule(
      { idempotencyKey: idem(), seasonId, ageGroup: "U9", minAge: 7, maxAge: 8 },
      as(),
    );
    expect(sent("age_rule")).toEqual([
      expect.objectContaining({ id: rule.id, op: "create", tenantId: A.tenantId }),
    ]);
  });

  it("a refused write publishes nothing", async () => {
    const desk = authAs({ tenantID: A.tenantId, grants: [grant("coach", A.rootPath)] });
    await expect(
      tenancy.setSportEnabled(
        { idempotencyKey: idem(), sportKey: "karate", enabled: false },
        { authData: desk },
      ),
    ).rejects.toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });
});
